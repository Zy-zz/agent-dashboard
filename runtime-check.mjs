import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  altiumSchema,altiumWorkflowStages,enviSchema,enviWorkflowStages,tecplotSchema,callbackSummary,fetchRuntime,runtimeFleet,runtimeObservation,runtimeRoleMarkup,runtimeSchema,
  runtimeStatusMarkup,runtimeConnection,runtimeExecutionState,runtimeSummaryMarkup,workflowStages,workflowDiagram,workflowDetail,runtimeTechnicalMarkup,runtimeCallRate,runtimeUsageStats,runtimeUsageReadout,runtimeChartSeries,runtimeChartTracks,runtimeChartPlot,runtimeIdentity,runtimeAssignment,assignmentPreview,
} from './src/runtime.mjs';

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8');
const definition = JSON.parse(read('./src/workflow.json'));
const now = Date.parse('2026-11-26T10:00:00.000Z');
const at = new Date(now).toISOString();
const worker = '11111111-1111-4111-8111-111111111111';
const callback = '22222222-2222-4222-8222-222222222222';
const artifact = '33333333-3333-4333-8333-333333333333';
const sourceId = '44444444-4444-4444-8444-444444444444';
const receipt = String.raw`C:\Users\Administrator\a2a-stacks\vasp-personal\runs\worker-03\${worker}\1\invocation.json`;
const gates = Object.fromEntries(definition.map(({id}) => [id,{decision:'unknown',at:null,review_task_id:null,evidence:[]}]));
const snapshot = {
  at,source_id:'a2a:zy-windows-02:vasp-personal-initial',protocol:'0.3.0',run_id:'vasp-personal-initial',
  machine:{id:'a2a:zy-windows-02',name:'zy-windows-02',os:'Windows Server 2022'},
  agents:[{id:'governor',role:'coordination'},{id:'worker-03',role:'dashboard-implementation'}],
  tasks:[
    {id:worker,stage:'P0',type:'implementation',state:'completed',owner:'worker-03',source_peer:'governor',
      callback_peer:'governor',source_task_id:sourceId,created_at:at,updated_at:at,artifact_ids:[artifact],title:'验证实时看板',summary:'核对调用和工作流。',
      assignment:{text:'\nInspect <img src=x onerror=fixture>\nSecond line.\n\nKeep longer private view.',redacted:true,truncated:false}},
    {id:callback,stage:null,type:'callback',state:'working',owner:'governor',source_peer:'worker-03',
      source_task_id:worker,updated_at:at,artifact_ids:[]},
  ],
  gates,invocations:[{peer:'worker-03',task_id:worker,reference:receipt,started_at:new Date(now-3000).toISOString(),
    requested_model:'gpt-6.2-sol',requested_effort:'max',verified_model:'gpt-6.2-sol',verified_effort:'max',
    finished_at:at,usage:[{input_tokens:14,output_tokens:3,cached_input_tokens:0}],
    attribution:{basis:'new_session',tokens:{input_tokens:14,output_tokens:3,cached_input_tokens:0,reasoning_output_tokens:2},elapsed_ms:3000,baseline_reference:null}}],
};
const state = {schema:runtimeSchema,status:'live',error:null,checked_at:at,snapshot};
const live = runtimeObservation(state,null,now);
assert.equal(live.status,'live');
assert.match(runtimeStatusMarkup(live), /实时.*zy-windows-02.*2026-11-26T10:00/);
assert.equal(runtimeObservation(state,null,now+30_001).status,'stale');
assert.equal(runtimeObservation(state,null,now-31_000).error,'source_clock');
assert.equal(runtimeObservation({...state,checked_at:new Date(now-31_000).toISOString()},null,now).error,'collector_stale');
assert.equal(runtimeObservation(undefined).status,'unavailable');
assert.equal(runtimeObservation(null,snapshot).status,'failed');
assert.equal(runtimeObservation({...state,snapshot:null}).status,'failed');
assert.equal(runtimeObservation({...state,schema:'raw-snapshot'}).snapshot,null);
const unavailable = {...state,status:'unavailable',error:'source_unreachable',snapshot:null};
const outage = runtimeObservation(unavailable,snapshot,now);
assert.equal(outage.snapshot,snapshot);
assert.match(runtimeStatusMarkup(outage), /失联.*最近快照/);
const response = (body,status) => new Response(JSON.stringify(body),{status});
assert.equal((await fetchRuntime(async()=>response(state,200),null,now)).status,'live');
assert.equal((await fetchRuntime(async()=>response(unavailable,503),snapshot,now)).snapshot,snapshot);
assert.equal((await fetchRuntime(async()=>response(state,503),null,now)).status,'failed');
assert.equal((await fetchRuntime(async()=>new Response('offline',{status:404}),snapshot,now)).error,'dashboard_http');
assert.equal((await fetchRuntime(async()=>new Response('<html>'),snapshot,now)).status,'failed');
assert.equal((await fetchRuntime(async()=>{throw new Error('fixture');},snapshot,now)).status,'unavailable');

{
  const connection = runtimeConnection({status:'unavailable',error:'source_unreachable',snapshot});
  assert.equal(connection.label,'失联');
  assert.equal(connection.attention,true);
  assert.match(connection.detail,/最后观测.*当前执行状态未确认/);
  for (const state of ['working','running','submitted','idle','blocked']) {
    assert.equal(runtimeExecutionState(state,connection),'unconfirmed');
    assert.equal(runtimeExecutionState(state,runtimeConnection({status:'live'})),state);
  }
  for (const state of ['completed','failed','canceled','rejected']) {
    assert.equal(runtimeExecutionState(state,connection),state);
  }
}
assert.equal(runtimeConnection({status:'stale',error:'source_stale',snapshot}).label,'快照超时');
assert.equal(runtimeConnection({status:'stale',error:'collector_stale',snapshot}).label,'采集失联');
assert.equal(runtimeConnection({status:'stale',error:'source_clock',snapshot}).label,'时间异常');
assert.equal(runtimeConnection({status:'failed',error:'state_invalid',snapshot}).label,'状态异常');
assert.match(runtimeConnection({status:'failed',error:'source_too_large',snapshot}).detail,/原始快照超过采集大小上限/);
assert.match(runtimeConnection().detail,/尚无运行时快照/);
assert.equal(runtimeConnection({status:'loading'}).attention,false);
const intentionalStop=runtimeConnection({status:'stale',error:'source_stopped',snapshot});
assert.equal(intentionalStop.label,'已停止');
assert.equal(intentionalStop.attention,false);
assert.equal(intentionalStop.historical,true);
const recovered=await fetchRuntime(async()=>response(state,200),outage.snapshot,now);
assert.equal(runtimeConnection(recovered).historical,false);
assert.equal(runtimeExecutionState('working',runtimeConnection(recovered)),'working');
assert.deepEqual(recovered.snapshot,snapshot,'recovery keeps real task and gate records intact');

const fleet = runtimeFleet(snapshot,definition);
assert.deepEqual(fleet.roles.map(role=>role.peer),['governor','worker-03']);
assert.deepEqual(fleet.edges.map(edge=>edge.kind).sort(),['delegates','message']);
assert.equal(runtimeFleet(null).roles.length,0);
assert.equal(runtimeFleet(null).calls.length,0);
assert.match(runtimeSummaryMarkup(fleet), /当前阶段 <strong>P0<\/strong>.*验收阶段 <strong>0\/13<\/strong>.*任务 <strong>1\/2<\/strong>.*TPS <b>1\.0<\/b>.*Cost <b>未知/);
const second = structuredClone(snapshot);
second.source_id=second.source_id.replace('02','03');
second.machine.id=second.machine.id.replace('02','03');
second.machine.name=second.machine.name.replace('02','03');
const anotherFleet = runtimeFleet(second);
assert.notEqual(anotherFleet.machines[0].id,fleet.machines[0].id);
assert.notEqual(anotherFleet.tasks[0].id,fleet.tasks[0].id);
assert.match(callbackSummary(fleet.tasks.find(task=>task.owner==='worker-03'),fleet.tasks),/接收「验证实时看板」的回调.*运行中/);
assert.match(callbackSummary(snapshot.tasks[0],[]),/送达状态未知/);
assert.match(callbackSummary({...snapshot.tasks[0],state:'submitted'},[]),/等待任务结束/);
const markup = runtimeRoleMarkup(fleet.roles[1],fleet,{expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(markup,/class="runtime-card-model"[^>]*>模型 <b>gpt-6\.2-sol · max · 已验证<\/b><\/div>.*任务与回调/s);
assert.match(markup,/worker-03.*gpt-6\.2-sol · max · 已验证.*TPS <b>1\.0<\/b>/s);
const collapsed=runtimeRoleMarkup(fleet.roles[1],fleet,{expanded:false,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(collapsed,/class="node-name">worker-03<\/span>.*TPS <b>1\.0<\/b>.*Cost <b>未知<\/b>/);
assert.doesNotMatch(collapsed,/gpt-6\.2-sol|验证实时看板|runtime-counts|调用详情/);
const altiumRun='altium-personal-'+sourceId;
const altium={...snapshot,machine:{id:'a2a:zy-windows-01',name:'zy-windows-01'},run_id:altiumRun,source_id:'a2a:zy-windows-01:'+altiumRun,
  agents:[snapshot.agents[0],{...snapshot.agents[1],model:'gpt-6.1-sol',effort:'high',model_observed:true,response_count:3,priced_responses:2,cost_usd:1.25}],
  tasks:snapshot.tasks.map(task=>({...task,stage:'P9',title:task.type==='callback'?'Altium 回调':'Altium 任务',assignment:undefined})),
  gates:{P9:{decision:'failed',at,evidence:[]}},invocations:[],
  phases:[{id:'P9',name:'工作站界面',status:'repair_in_progress',depends:[]}],
  responses:[{peer:'worker-03',at,usd:0.25},{peer:'governor',at,usd:0.5},{peer:'governor',at:new Date(now+1000).toISOString()}]};
assert.equal(runtimeObservation({...state,schema:altiumSchema,snapshot:altium},null,now,altiumSchema).status,'live');
for (const age of [40_000,90_000,180_000]) {
  assert.equal(runtimeObservation({...state,schema:altiumSchema,snapshot:altium},null,now+age,altiumSchema).status,'live');
}
assert.equal(runtimeObservation({...state,schema:altiumSchema,snapshot:altium},null,now+180_001,altiumSchema).status,'stale');
assert.equal(runtimeObservation({...state,schema:altiumSchema,snapshot:altium,
  checked_at:new Date(now-180_001).toISOString()},null,now,altiumSchema).error,'collector_stale');
assert.equal((await fetchRuntime(async()=>{throw new Error('fixture');},altium,now,altiumSchema)).status,'unavailable');
assert.equal(runtimeObservation({...state,snapshot:altium},null,now).status,'failed');
const combined=runtimeFleet(snapshot,definition,altium);
assert.equal(combined.machines.length,2);
assert.equal(new Set(combined.tasks.map(task=>task.uiIndex)).size,4);
assert.match(runtimeSummaryMarkup(combined),/任务 <strong>1\/2/);
const altiumRole=combined.roles.find(role=>role.altium&&role.peer==='worker-03');
const altiumCard=runtimeRoleMarkup(altiumRole,combined,{expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(altiumCard,/TPS <b>未知<\/b>.*Cost <b>部分 \$1\.25<\/b>.*模型 <b>gpt-6\.1-sol · high · 已观测<\/b>.*Altium 任务/s);
assert.doesNotMatch(altiumCard,/验证实时看板|调用详情/);
const altiumStages=altiumWorkflowStages(altium,combined.tasks.filter(task=>task.cluster_id===altium.source_id));
assert.equal(altiumStages[0].status,'repair_in_progress');
assert.match(workflowDetail(altiumStages[0],altiumStages[0].tasks),/整改中.*验收失败.*Altium 任务/s);
const altiumReceipts=runtimeChartSeries(combined.altiumCalls);
const altiumRoles=combined.roles.filter(role=>role.altium);
const altiumTracks=runtimeChartTracks(altiumReceipts,altiumRoles,'all');
assert.equal(altiumTracks[0].points.length,1,'Altium response cost is plotted per minute');
assert.deepEqual(runtimeUsageStats(combined.altiumCalls),{...runtimeUsageStats([]),count:3,priced:2,cost:0.75});
assert.equal(runtimeChartTracks(altiumReceipts,altiumRoles,'worker-03')[0].points[0].cost,0.25);
const altiumPlot=runtimeChartPlot(altiumTracks,320,{source:'altium_responses'}).markup;
assert.match(altiumPlot,/data-axis-max="rate">未知/);
assert.match(altiumPlot,/data-axis-label="cost">Cost.*data-axis-max="cost">\$0\.75/s);
assert.match(altiumPlot,/data-chart-point="0" style=/,'cost points remain keyboard accessible without measured TPS');

const unknown={decision:'unknown',at:null,review_task_id:null,evidence:[]};
const enviSource='a2a:crucible-win-17:envi-personal';
const enviRef=`runs/worker-03/${worker}/1/invocation.json`;
const envi={at,source_id:enviSource,run_id:'envi-personal',protocol:'0.3.0',
  machine:{id:'a2a:crucible-win-17',name:'CRUCIBLE-WIN-17',os:'Windows'},
  agents:[{id:'governor',role:'coordination',model:'gpt-6.1-sol',effort:'xhigh'},
    {id:'worker-03',role:'workstation-ui',model:'gpt-6.2-sol',effort:'xhigh'}],
  tasks:[{...snapshot.tasks[0],stage:'M0',state:'working',title:'ENVI 原版取证',assignment:undefined}],
  gates:{M0:unknown,M1:unknown},workflow:[
    {id:'M0',name:'原版取证与验收基线',phase:'ENVI',criterion:'独立审查取证',authorized:true,depends:[]},
    {id:'M1',name:'首条独立工作流',phase:'ENVI',criterion:'独立端到端验证',authorized:true,depends:['M0']},
  ],invocations:[{...snapshot.invocations[0],reference:enviRef,requested_effort:'xhigh',verified_effort:'high',attribution:undefined}]};
const enviState={...state,schema:enviSchema,snapshot:envi};
assert.equal(runtimeObservation(enviState,null,now,enviSchema).status,'live');
assert.equal(runtimeObservation(enviState,null,now+30_001,enviSchema).status,'stale');
assert.equal(runtimeObservation({...enviState,snapshot:{...envi,gates:{...envi.gates,M1:{decision:'passed',at,evidence:['docs/review.json']}}}},null,now,enviSchema).status,'failed');
const trio=runtimeFleet(snapshot,definition,altium,envi);
assert.deepEqual(trio.machines.map(machine=>machine.name),['zy-windows-02','zy-windows-01','CRUCIBLE-WIN-17']);
assert.equal(new Set(trio.roles.map(role=>role.id)).size,trio.roles.length);
assert.deepEqual(trio.calls.map(call=>call.uiIndex),[0,1]);
assert.equal(runtimeSummaryMarkup(trio),runtimeSummaryMarkup(fleet),'ENVI receipts cannot alter VASP totals');
const enviTasks=trio.tasks.filter(task=>task.cluster_id===enviSource);
const enviRole=trio.roles.find(role=>role.envi&&role.peer==='worker-03');
const expandedStyle={expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}};
assert.match(runtimeRoleMarkup(enviRole,trio,expandedStyle),/TPS <b>未知.*Cost <b>未知.*gpt-6\.2-sol · xhigh · 已请求.*已验证 <b>gpt-6\.2-sol · high.*工作站界面/s);
assert.match(runtimeRoleMarkup(trio.roles.find(role=>role.envi&&role.peer==='governor'),trio,expandedStyle),/gpt-6\.1-sol · xhigh · 已请求.*暂无回执证明/s);
const enviTaskInfo=runtimeTechnicalMarkup('task',enviTasks[0],trio);
assert.ok(enviTaskInfo.includes(enviRef)&&!enviTaskInfo.includes(receipt));
const enviStages=enviWorkflowStages(envi,enviTasks);
assert.deepEqual(enviStages.map(stage=>stage.status),['in_progress','awaiting_dependency']);
assert.match(workflowDiagram(enviStages,'M1',2),/data-workflow-edge="M0-M1"/);
assert.match(workflowDetail(enviStages[0],enviTasks),/执行中.*验收未知.*ENVI 原版取证/s);
const reviewed={...envi,gates:{...envi.gates,M0:{decision:'passed',at,evidence:['docs/evidence/M0/review.json']}}};
assert.equal(runtimeObservation({...enviState,snapshot:reviewed},null,now,enviSchema).status,'live');
assert.deepEqual(enviWorkflowStages(reviewed,enviTasks).map(stage=>stage.status),['passed','unknown']);
const enviM2={...reviewed,
  workflow:[...envi.workflow,{id:'M2',name:'高阶遥感分析',phase:'扩展',criterion:'独立验证',authorized:true,depends:['M1']}],
  gates:{M0:reviewed.gates.M0,M1:{decision:'passed',at,evidence:['docs/evidence/M1/review.json']},M2:unknown},
  active_group_id:'group-02',
  groups:[
    {id:'group-01',name:'M0-M1 初始组',stages:['M0','M1'],status:'completed',created_at:at,archived_at:at,launched_by:'operator',peers:['worker-03']},
    {id:'group-02',name:'M2 扩展组',stages:['M2'],status:'active',created_at:at,launched_by:'governor',peers:['worker-03']},
  ],
};
assert.equal(runtimeObservation({...enviState,snapshot:enviM2},null,now,enviSchema).status,'live');
assert.equal(runtimeObservation({...enviState,snapshot:{...enviM2,active_group_id:'missing'}},null,now,enviSchema).status,'failed');
const liveCall={peer:'worker-01',task_id:worker,started_at:'2026-11-27T08:00:00Z',finished_at:null,observed_at:'2026-11-27T08:00:20Z',
  requested_model:'gpt-6.2-sol',requested_effort:'xhigh',verified_model:'gpt-6.2-sol',verified_effort:'xhigh',
  read_only_verified:false,reference:enviRef,usage:[{input_tokens:1000,cached_input_tokens:400,output_tokens:400}],
  attribution:{basis:'live_session',tokens:{input_tokens:1000,cached_input_tokens:400,output_tokens:400},elapsed_ms:20000,baseline_reference:null},
  estimated_usd:0.00524};
const liveStats=runtimeUsageStats([liveCall]);
assert.equal(liveStats.rate,20);
assert.equal(liveStats.cost,0.00524);
console.log('PASS: ENVI fleet, M2 multi-group, live rollout TPS/Cost, dependency, evidence, model and usage source isolation.');

const tecplot={...envi,machine:{...envi.machine,id:'a2a:crucible-win-22',name:'CRUCIBLE-WIN-22'},source_id:'a2a:crucible-win-22:tecplot-personal',run_id:'tecplot-personal',
  workflow:Array.from({length:5},(_,i)=>({id:`M${i}`,name:`Tecplot M${i}`,phase:'Tecplot',criterion:'独立验收',authorized:i<2,depends:i?[`M${i-1}`]:[]})),
  gates:Object.fromEntries(Array.from({length:5},(_,i)=>[`M${i}`,{decision:'unknown',at:null,evidence:[]}])),
  tasks:envi.tasks.map(task=>({...task,title:'Tecplot 原版取证'}))};
const tecplotState={...state,schema:tecplotSchema,snapshot:tecplot};
assert.equal(runtimeObservation(tecplotState,null,now,tecplotSchema).status,'live');
assert.equal(runtimeObservation({...tecplotState,snapshot:envi},null,now,tecplotSchema).status,'failed');
assert.equal(runtimeObservation(tecplotState,null,now,enviSchema).status,'failed');
const stoppedEnvi={...enviState,status:'stale',error:'source_stopped'};
assert.equal(runtimeObservation(stoppedEnvi,null,now+100_000,enviSchema).error,'source_stopped');
assert.match(runtimeStatusMarkup(runtimeObservation(stoppedEnvi,null,now,enviSchema)),/已停止，显示历史快照/);
const fourSources=runtimeFleet(snapshot,definition,altium,envi,tecplot);
assert.equal(fourSources.clusters.length,4);
assert.equal(fourSources.machines.length,4,'ENVI and Tecplot use separate machines');
assert.equal(new Set(fourSources.roles.map(role=>role.id)).size,fourSources.roles.length);
assert.equal(new Set(fourSources.tasks.map(task=>task.id)).size,fourSources.tasks.length);
const tecplotRole=fourSources.roles.find(role=>role.tecplot&&role.peer==='worker-03');
assert.match(runtimeRoleMarkup(tecplotRole,fourSources,expandedStyle),/gpt-6\.2-sol · xhigh · 已请求.*已验证 <b>gpt-6\.2-sol · high/s);
assert.equal(fourSources.tasks.filter(task=>task.cluster_id===tecplot.source_id).length,tecplot.tasks.length);
assert.deepEqual(enviWorkflowStages(tecplot,[]).map(stage=>stage.status),['unknown','awaiting_dependency','planned','planned','planned']);
console.log('PASS: Tecplot and historical ENVI preserve separate identities, roles, task namespaces, gates and model receipts on one machine.');


assert.match(markup,/输入 <b>14<\/b>.*缓存读取 <b>0<\/b>.*输出 <b>3<\/b>.*推理 <b>2<\/b>/);
assert.match(markup,/CLI 回执 · 新会话用量/);
for(const value of [worker,callback,artifact,receipt])assert.ok(!markup.includes(value));
const named = fleet.tasks.find(task=>task.owner==='worker-03');
assert.match(markup,/验证实时看板.*核对调用和工作流/);
const tech=runtimeTechnicalMarkup('task',named,fleet).replaceAll('&amp;','&');
const dispatch=runtimeAssignment(named,fleet.tasks);
assert.equal(dispatch.original.source_peer,'governor');
assert.deepEqual(assignmentPreview(dispatch.text),{text:'Inspect <img src=x onerror=fixture>\nSecond line.',more:true});
const shortCommit='9f208351';
const shortText=`Check commit \`${shortCommit}\`, mac-browser-candidate-${shortCommit}.json and mac-live-token-proof-${shortCommit}.json. Keep deadbeef and 20261126.`;
assert.equal(assignmentPreview('Commit hash (a1b2c3d).').text,'Commit hash ([技术引用省略]).');
const shortAssignment={text:shortText,redacted:false,truncated:false};
const shortFleet=runtimeFleet({...snapshot,tasks:[{...snapshot.tasks[0],assignment:shortAssignment},snapshot.tasks[1]]},definition);
const shortTask=shortFleet.tasks.find(task=>task.owner==='worker-03');
const ordinaryText=`Display ${shortCommit}, deadbeef and 20261126 as sample values.`;
assert.deepEqual(assignmentPreview(ordinaryText),{text:ordinaryText,more:false});
assert.deepEqual(assignmentPreview(shortText),{
  text:'Check commit `[技术引用省略]`, mac-browser-candidate-[技术引用省略].json and mac-live-token-proof-[技术引用省略].json. Keep deadbeef and 20261126.',more:false
});
const shortCard=runtimeRoleMarkup(shortFleet.roles[1],shortFleet,{expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.ok(!shortCard.includes(shortCommit));
assert.ok(shortCard.includes('Keep deadbeef and 20261126.'));
assert.ok(runtimeTechnicalMarkup('assignment',shortTask,shortFleet).includes('<span>'+shortText+'</span>'));
const longCommit='d'.repeat(40), exactTimestamp='2026-11-26T12:06:05.123Z';

const comparedCommit='a73495fb';
const diffRange=`git diff ${shortCommit}..${comparedCommit}`;
const evidenceLog=String.raw`C:\Users\Administrator\vasp-control\mac-check-${shortCommit}.log`;
const reviewDate='Review 20261126 as a date.';
const omitted='[技术引用省略]';
for(const [text,preview] of [
  [diffRange,`git diff ${omitted}..${omitted}`],
  [`git diff ${longCommit}...${shortCommit}.`,`git diff ${omitted}...${omitted}.`],
  [`git diff ${shortCommit} ${comparedCommit}`,`git diff ${omitted} ${omitted}`],
  [`git diff -- ${shortCommit}`,`git diff -- ${shortCommit}`],
  [evidenceLog,evidenceLog.replace(shortCommit,omitted)],
  ['mac-collector-54018604.log',`mac-collector-${omitted}.log`],
  [`mac-final-proof-${comparedCommit}.json`,`mac-final-proof-${omitted}.json`],
  [`sample-mac-check-${shortCommit}.log`,`sample-mac-check-${shortCommit}.log`],
  [reviewDate,reviewDate],
])assert.deepEqual(assignmentPreview(text),{text:preview,more:false});

const exactReferenceText=[diffRange,evidenceLog,reviewDate,longCommit].join('\n');
const referenceTask={...named,assignment:{text:exactReferenceText,redacted:false,truncated:false}};
assert.ok(runtimeTechnicalMarkup('assignment',referenceTask,fleet).includes('<span>'+exactReferenceText+'</span>'));
const promptStart=`\nCompare ${worker}, ${longCommit}, and ${exactTimestamp}.`;
const promptEnd='\n\nFinal line.';
const fullText=promptStart+'\u{1F9EA}'.repeat(16_000-promptStart.length-promptEnd.length)+promptEnd;
const longAssignment={text:fullText,redacted:false,truncated:false};
const longFleet=runtimeFleet({...snapshot,tasks:[{...snapshot.tasks[0],assignment:longAssignment},snapshot.tasks[1]]},definition);
const longTask=longFleet.tasks.find(task=>task.owner==='worker-03');
assert.equal(Array.from(fullText).length,16_000);
assert.equal(runtimeAssignment(longTask,longFleet.tasks).text,fullText);
const longCard=runtimeRoleMarkup(longFleet.roles[1],longFleet,{expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(longCard,/Compare \[技术引用省略\], \[技术引用省略\], and \[技术引用省略\]\./);
for(const item of [worker,longCommit,exactTimestamp])assert.ok(!longCard.includes(item));
const fullView=runtimeTechnicalMarkup('assignment',longTask,longFleet);
assert.ok(fullView.includes('<span>'+fullText+'</span>'),'the opt-in view preserves the leading newline, references, and final line');
assert.equal(runtimeAssignment({...longTask,assignment:{...longAssignment,text:fullText+'文'}},longFleet.tasks),null);
assert.match(runtimeTechnicalMarkup('assignment',{...longTask,assignment:{...longAssignment,truncated:true}},longFleet),/已截断至 16,000 个字符/);
assert.equal(runtimeIdentity('task',named,fleet.tasks),worker);
assert.equal(runtimeIdentity('source',named,fleet.tasks),sourceId);
assert.equal(runtimeIdentity('callback',named,fleet.tasks),callback);
assert.match(markup,/data-copy-kind="task".*data-copy-kind="source".*data-copy-kind="callback"/s);
assert.match(markup,/Inspect &lt;img src=x onerror=fixture&gt;/);
assert.doesNotMatch(markup,/<img src=x|longer private view/);
assert.ok(!markup.includes(sourceId));
for(const [,shown] of markup.matchAll(/<time[^>]*>([^<]+)<\/time>/g))assert.doesNotMatch(shown,/\d{2}:\d{2}:\d{2}|T\d{2}:/);
const larger=runtimeTechnicalMarkup('assignment',named,fleet);
assert.match(larger,/&lt;img src=x onerror=fixture&gt;.*longer private view/s);
assert.match(larger,/含已遮盖内容/);
const receiptTask=fleet.tasks.find(task=>task.type==='callback');
assert.equal(runtimeAssignment(receiptTask,fleet.tasks).original,named);
assert.equal(runtimeAssignment({...receiptTask,owner:'worker-01'},fleet.tasks),null);
const callbackMarkup=runtimeRoleMarkup(fleet.roles[0],fleet,{expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(callbackMarkup,/关联原派单<\/b> · governor · 验证实时看板/);
for(const value of [worker,callback,artifact,receipt])assert.ok(tech.includes(value));

const legacy = structuredClone(snapshot);
legacy.tasks[0].id='3676cd87-639b-4dcb-9bf7-fe58b7e2d77c';
legacy.tasks[0].title='<fixture>';
legacy.tasks[1].source_task_id=legacy.tasks[0].id;
assert.equal(runtimeFleet(legacy,definition).tasks[0].name,'接入 Windows 实时看板');
assert.equal(runtimeFleet(legacy,definition).tasks[1].name,'接收「接入 Windows 实时看板」的回调');
const anonymous=structuredClone(snapshot);
delete anonymous.tasks[0].title;
assert.equal(runtimeFleet(anonymous,definition).tasks[0].name,'实施运行环境与看板接入');

const firstCall=snapshot.invocations[0];
const missingTiming={...firstCall,reference:receipt+'-missing-time',attribution:{...firstCall.attribution,elapsed_ms:null}};
const cumulativeOnly={...firstCall,reference:receipt+'-cumulative',attribution:null,usage_gap:'unattributed'};
const partial={...firstCall,reference:receipt+'-partial',attribution:{basis:'session_delta',tokens:{input_tokens:9},elapsed_ms:2000}};
assert.equal(runtimeCallRate(missingTiming),null);
assert.equal(runtimeCallRate(cumulativeOnly),null);
const samples=[firstCall,firstCall,missingTiming,cumulativeOnly,partial];
const stats=runtimeUsageStats(samples);
assert.deepEqual([stats.count,stats.measured,stats.rate],[4,1,1]);
assert.deepEqual(stats.counts.input_tokens,{count:3,total:37});
assert.deepEqual(stats.counts.cached_input_tokens,{count:2,total:0});
assert.deepEqual(stats.counts.output_tokens,{count:2,total:6});
assert.deepEqual(runtimeChartSeries(samples,null,now).map(point=>point.rate),[1,null,null,null]);
const rates=[0.000002,0.000010,0.0000001];
const pricing={source:'flowline_local_plist',catalog_updated_ms:1795657473497,rates:{'gpt-6.2-sol':rates}};
const pricedCall={...firstCall,estimated_usd:0.000058};
const simultaneous={...firstCall,peer:'governor',reference:receipt+'-simultaneous',estimated_usd:0.000058};
const serial={...simultaneous,reference:receipt+'-serial',started_at:at,finished_at:new Date(now+3000).toISOString()};
assert.equal(runtimeUsageStats([pricedCall,simultaneous,pricedCall]).rate,2);
assert.equal(runtimeUsageStats([pricedCall,serial]).rate,1);
assert.equal(runtimeUsageStats([pricedCall,simultaneous,pricedCall]).cost,0.000116);
assert.equal(runtimeUsageStats([pricedCall,missingTiming]).priced,1);
assert.equal(runtimeUsageStats([missingTiming]).cost,null);
const mismatched={...serial,attribution:{...serial.attribution,elapsed_ms:1000}};
assert.equal(runtimeCallRate(mismatched),null);
assert.equal(runtimeUsageStats([pricedCall,mismatched]).rate,1);
const aggregate=runtimeChartTracks(runtimeChartSeries([pricedCall,simultaneous]),fleet.roles,'all');
assert.equal(aggregate[0].points.length,1);
assert.equal(aggregate[0].points[0].rate,2);
const serialChart=runtimeChartTracks(runtimeChartSeries([pricedCall,serial]),fleet.roles,'all');
assert.equal(serialChart[0].points.at(-1).rate,1);
assert.equal(serialChart[0].points.at(-1).cost,0.000116);
const comparison=runtimeChartTracks(runtimeChartSeries([pricedCall,simultaneous,serial,missingTiming]),fleet.roles,'agents');
assert.equal(new Set(comparison.map(track=>track.color)).size,2);
assert.equal(comparison.find(track=>track.id==='worker-03').points[0].priced,1);
const plot=runtimeChartPlot(comparison,440,pricing).markup;
assert.match(plot,/<path d="M[^"]+ L[^"]+" stroke="#[A-F0-9]+" class="runtime-chart-line"/);
assert.match(plot,/runtime-chart-partial/);
assert.match(plot,/含工具与等待/);
assert.match(plot,/API 等值 USD 估算/);
assert.match(plot,/价表更新 2026-11-26T01:44:33\.497Z/);
const missingTime={...pricing,catalog_updated_ms:null,cache_mtime_ms:now};
assert.match(runtimeUsageReadout(runtimeUsageStats([pricedCall]),missingTime).costTitle,/价表更新时间未知/);
assert.doesNotMatch(plot,/缓存读取（含于输入）/);
const gapCall={...missingTiming,started_at:at,finished_at:new Date(now+6000).toISOString()};
assert.match(runtimeChartPlot(runtimeChartTracks(runtimeChartSeries([pricedCall,gapCall]),fleet.roles,'all'),440,pricing).markup,/runtime-chart-gap/);
const partialDef = definition.map(s => s.id === 'P8' ? {...s, authorized: false} : s);
const pricedFleet=runtimeFleet({...snapshot,pricing,invocations:[pricedCall,missingTiming],
  gates:{...gates,P0:{...gates.P0,decision:'passed'},P8:{...gates.P8,decision:'passed'}}},partialDef);
const pricedSummary=runtimeSummaryMarkup(pricedFleet);
assert.match(pricedSummary,/当前阶段 <strong>P1<\/strong>.*验收阶段 <strong>1\/13<\/strong>.*任务 <strong>1\/2<\/strong>/);
const pricedRole=pricedFleet.roles.find(role=>role.peer==='worker-03');
const pricedCard=runtimeRoleMarkup(pricedRole,pricedFleet,{expanded:false,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(pricedCard,/Cost <b>部分 \$0\.000058<\/b>/);
const receiptDetails=runtimeTechnicalMarkup('call',pricedFleet.calls[0],pricedFleet);
assert.match(receiptDetails,/Flowline 输入 \/ 输出 \/ 缓存输入.*0\.000002 \/ 0\.00001 \/ 1e-7/);
console.log('PASS: overlapping versus serial receipt TPS, deduplicated Flowline cost, partial coverage, and Agent SVG tracks.');

const laterAt=new Date(now+5000).toISOString();
const polled=runtimeObservation({...state,checked_at:laterAt,snapshot:{...snapshot,at:laterAt,invocations:samples}},live.snapshot,now+5000);
const polledAgain=runtimeObservation({...state,checked_at:laterAt,snapshot:{...snapshot,at:laterAt,invocations:[...samples,...samples]}},polled.snapshot,now+5000);
assert.equal(polledAgain.status,'live');
assert.deepEqual(runtimeUsageStats(runtimeFleet(polledAgain.snapshot,definition).calls),runtimeUsageStats(runtimeFleet(polled.snapshot,definition).calls));
console.log('PASS: repeated polling preserves usage totals and rate coverage for repeated receipts.');
assert.doesNotMatch(markup,/\$0\.00|模拟数据|已验收/);

assert.equal(definition.length,13);
const stages = workflowStages(definition,snapshot);
assert.equal(stages[0].status,'unknown');
assert.equal(stages[0].tasks[0].state,'completed');
assert.deepEqual(stages.filter(stage=>stage.authorized).map(stage=>stage.id),Array.from({length:13},(_,i)=>'P'+i));
assert.deepEqual(stages.slice(8).map(stage=>stage.status),Array(5).fill('unknown'));
const plannedStages = workflowStages(partialDef,snapshot);
assert.equal(plannedStages[8].status,'planned');
assert.match(workflowDetail(plannedStages[8]),/计划中/);
assert.match(workflowDetail(stages[4]),/P4 领域模型与持久化.*前置阶段.*P3/);
for(let index=3;index<12;index++){
  const predecessor=stages[index].id;
  const stage=stages[index+1];
  assert.deepEqual(stage.depends,[predecessor]);
  assert.equal(stage.status,'unknown');
  const passed=Object.fromEntries(stages.slice(0,index).map(({id})=>[id,{...gates[id],decision:'passed'}]));
  for(const decision of ['unknown','failed','passed']){
    const gated={...snapshot,gates:{...gates,...passed,[predecessor]:{...gates[predecessor],decision}}};
    const current=decision==='passed'?stage.id:predecessor;
    const accepted=index+(decision==='passed'?1:0);
    const summary=runtimeSummaryMarkup(runtimeFleet(gated,definition));
    assert.ok(summary.includes('当前阶段 <strong>'+current+'</strong>'));
    assert.ok(summary.includes('验收阶段 <strong>'+accepted+'/13</strong>'));
  }
}
assert.ok(stages[0].evidence.includes(receipt));
assert.ok(stages[0].evidence.includes('artifact:'+artifact));
for (const columns of [5,3]) {
  const graph = workflowDiagram(stages,'P12',columns);
  assert.equal((graph.match(/data-workflow-stage=/g) ?? []).length,13);
  assert.equal((graph.match(/data-workflow-edge=/g) ?? []).length,12);
  assert.match(graph,/data-workflow-stage="P12" aria-pressed="true" aria-controls="workflow-detail"/);
  for (const stage of definition) for (const dep of stage.depends) {
    assert.ok(graph.includes(`data-workflow-edge="${dep}-${stage.id}"`));
  }
  assert.doesNotMatch(graph,/<details|<summary/);
  assert.match(graph,/markerUnits="userSpaceOnUse" markerWidth="7".*refX="7" refY="3"/);
  assert.match(graph,/data-workflow-edge="P0-P1" x1="191" y1="48" x2="209" y2="48"/);
}
const details = workflowDetail(stages[0],fleet.tasks);
assert.match(details,/验收条件.*前置阶段.*已分配的 CLI 任务.*验证实时看板.*CLI 已完成.*证据/s);
assert.match(workflowDetail(stages[12]),/P12 Windows 自用交付.*前置阶段.*P11/);
assert.doesNotMatch(details,/<details|<summary/);
for(const value of [worker,callback,artifact,receipt])assert.ok(!details.includes(value));
for (const decision of ['passed','failed']) {
  const accepted = {...snapshot,gates:{...gates,P0:{decision,at,review_task_id:callback,evidence:[receipt]}}};
  const [stage] = workflowStages(definition,accepted);
  assert.equal(stage.status,decision);
  assert.match(workflowDetail(stage),/阶段技术详情/);
  assert.ok(!workflowDetail(stage).includes(callback));
  assert.ok(runtimeTechnicalMarkup('stage',stage,fleet).includes(callback));
}
const html = read('./src/index.html');
assert.match(html, /id="open-workflow"[^>]*>总流程<\/button>/);
assert.match(html, /id="dag-view"/);
assert.equal((html.match(/id="inspector"/g) ?? []).length,1);
console.log('PASS: runtime HTTP response handling, partial usage and rate gaps, readable tasks, opt-in IDs, callbacks, gate authority and 13-node workflow.');

if (process.argv[2]) {
  const actual = JSON.parse(readFileSync(resolve(process.argv[2]), 'utf8'));
  const observed = runtimeObservation(actual);
  assert.equal(observed.status,'live',observed.error);
  const real = observed.snapshot;
  assert.equal(real.machine.name,'zy-windows-02');
  assert.deepEqual(real.agents.map(peer=>peer.id),['governor','worker-01','worker-02','worker-03','worker-04']);
  assert.ok(real.invocations.some(call=>call.peer==='governor' && call.verified_model==='gpt-6.2-sol' && call.verified_effort==='max' && call.read_only_verified));
  assert.equal(workflowStages(definition,real).length,13);
  const realFleet = runtimeFleet(real,definition);
  const measured = realFleet.calls.filter(call=>runtimeCallRate(call)!==null);
  assert.ok(measured.some(call=>call.attribution.basis==='session_delta'));
  assert.match(runtimeSummaryMarkup(realFleet), /TPS <b>[\d.]+<\/b>.*Cost <b>/);
  const original=realFleet.tasks.find(task=>task.name==='接入 Windows 实时看板');
  assert.equal(runtimeAssignment(original,realFleet.tasks).original.source_peer,'governor');
  assert.ok(runtimeAssignment(original,realFleet.tasks).text.includes(String.raw`C:\Users\Administrator\agent-dashboard`));
  const linked=realFleet.tasks.find(task=>task.type==='callback'&&task.source_task_id===original.task_id);
  assert.equal(runtimeAssignment(linked,realFleet.tasks).original,original);
  console.log('PASS: real legacy dispatch retains its private workspace path and linked callback provenance.');
  const verified=measured.find(call=>call.peer==='governor'&&call.attribution.basis==='session_delta');
  console.log(`Observed one resumed governor call: ${verified.attribution.tokens.output_tokens} attributable output tokens / ${verified.attribution.elapsed_ms} ms = ${runtimeCallRate(verified).toFixed(3)} invocation-average tok/s. Rates available for ${measured.length}/${realFleet.calls.length} receipts.`);
  console.log(`PASS: real ${real.source_id} at ${real.at}, ${real.agents.length} agents, ${real.tasks.length} tasks, ${real.invocations.length} receipts; P0 gate ${real.gates.P0.decision}.`);
}
