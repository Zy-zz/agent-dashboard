import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  callbackSummary,fetchRuntime,runtimeFleet,runtimeObservation,runtimeRoleMarkup,runtimeSchema,
  runtimeStatusMarkup,runtimeSummaryMarkup,workflowStages,workflowDiagram,workflowDetail,
} from './src/runtime.mjs';

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8');
const definition = JSON.parse(read('./src/workflow.json'));
const now = Date.parse('2026-11-26T10:00:00.000Z');
const at = new Date(now).toISOString();
const worker = '11111111-1111-4111-8111-111111111111';
const callback = '22222222-2222-4222-8222-222222222222';
const artifact = '33333333-3333-4333-8333-333333333333';
const receipt = String.raw`C:\Users\Administrator\a2a-stacks\vasp-personal\runs\worker-03\${worker}\1\invocation.json`;
const gates = Object.fromEntries(definition.map(({id}) => [id,{decision:'unknown',at:null,review_task_id:null,evidence:[]}]));
const snapshot = {
  at,source_id:'a2a:zy-windows-02:vasp-personal-initial',protocol:'0.3.0',run_id:'vasp-personal-initial',
  machine:{id:'a2a:zy-windows-02',name:'zy-windows-02',os:'Windows Server 2022'},
  agents:[{id:'governor',role:'coordination'},{id:'worker-03',role:'dashboard-implementation'}],
  tasks:[
    {id:worker,stage:'P0',type:'implementation',state:'completed',owner:'worker-03',source_peer:'governor',
      callback_peer:'governor',created_at:at,updated_at:at,artifact_ids:[artifact]},
    {id:callback,stage:null,type:'callback',state:'working',owner:'governor',source_peer:'worker-03',
      source_task_id:worker,updated_at:at,artifact_ids:[]},
  ],
  gates,invocations:[{peer:'worker-03',task_id:worker,reference:receipt,started_at:at,
    requested_model:'gpt-6.2-sol',requested_effort:'max',verified_model:'gpt-6.2-sol',verified_effort:'max',
    usage:[{input_tokens:14,output_tokens:3,cached_input_tokens:0}]}],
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
assert.match(runtimeStatusMarkup(outage), /来源不可用.*最近快照/);
const response = (body,status) => new Response(JSON.stringify(body),{status});
assert.equal((await fetchRuntime(async()=>response(state,200),null,now)).status,'live');
assert.equal((await fetchRuntime(async()=>response(unavailable,503),snapshot,now)).snapshot,snapshot);
assert.equal((await fetchRuntime(async()=>response(state,503),null,now)).status,'failed');
assert.equal((await fetchRuntime(async()=>new Response('offline',{status:404}),snapshot,now)).error,'dashboard_http');
assert.equal((await fetchRuntime(async()=>new Response('<html>'),snapshot,now)).status,'failed');
assert.equal((await fetchRuntime(async()=>{throw new Error('fixture');},snapshot,now)).status,'unavailable');

const fleet = runtimeFleet(snapshot);
assert.deepEqual(fleet.roles.map(role=>role.peer),['governor','worker-03']);
assert.deepEqual(fleet.edges.map(edge=>edge.kind),['delegates','message']);
assert.equal(runtimeFleet(null).roles.length,0);
assert.equal(runtimeFleet(null).calls.length,0);
assert.match(runtimeSummaryMarkup(fleet), /验收 <strong>0\/13<\/strong>.*CLI <strong>1\/2<\/strong>.*TPS <strong>未知<\/strong>.*Cost <strong>未知/);
const second = structuredClone(snapshot);
second.source_id=second.source_id.replace('02','03');
second.machine.id=second.machine.id.replace('02','03');
second.machine.name=second.machine.name.replace('02','03');
const anotherFleet = runtimeFleet(second);
assert.notEqual(anotherFleet.machines[0].id,fleet.machines[0].id);
assert.notEqual(anotherFleet.tasks[0].id,fleet.tasks[0].id);
assert.match(callbackSummary(snapshot.tasks[0],snapshot.tasks),/接收任务 22222222.*运行中/);
assert.match(callbackSummary(snapshot.tasks[0],[]),/送达状态未知/);
assert.match(callbackSummary({...snapshot.tasks[0],state:'submitted'},[]),/等待任务结束/);
const markup = runtimeRoleMarkup(fleet.roles[1],fleet,{expanded:true,showTasks:false,related:true,matched:true,color:{accent:'#35529B',line:'#8EADF1'}});
assert.match(markup,/worker-03.*gpt-6\.2-sol · max · 已验证.*输入 14 · 输出 3 · 缓存读取 0/);
assert.doesNotMatch(markup,/\$0\.00|模拟数据|已验收/);

assert.equal(definition.length,13);
const stages = workflowStages(definition,snapshot);
assert.equal(stages[0].status,'unknown');
assert.equal(stages[0].tasks[0].state,'completed');
assert.deepEqual(stages.slice(4).map(stage=>stage.status), Array(9).fill('planned'));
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
}
const details = workflowDetail(stages[0],snapshot.tasks);
assert.match(details,/验收条件.*前置阶段.*已分配的 CLI 任务.*CLI 已完成.*证据引用/);
assert.match(workflowDetail(stages[12]),/P12 Windows 自用交付.*计划中.*前置阶段.*P11/);
assert.doesNotMatch(details,/<details|<summary/);
for (const decision of ['passed','failed']) {
  const accepted = {...snapshot,gates:{...gates,P0:{decision,at,review_task_id:callback,evidence:[receipt]}}};
  const [stage] = workflowStages(definition,accepted);
  assert.equal(stage.status,decision);
  assert.match(workflowDetail(stage),/独立审查.*22222222/);
}
const html = read('./src/index.html');
assert.match(html, /id="open-workflow"[^>]*>总流程<\/button>/);
assert.match(html, /<dialog id="workflow-dialog"/);
assert.equal((html.match(/id="workflow-detail"/g) ?? []).length,1);
console.log('PASS: runtime HTTP response handling, unknown metrics, callback evidence, gate authority, namespaced IDs, and 13-node workflow state and markup.');

if (process.argv[2]) {
  const actual = JSON.parse(readFileSync(resolve(process.argv[2]), 'utf8'));
  const observed = runtimeObservation(actual);
  assert.equal(observed.status,'live',observed.error);
  const real = observed.snapshot;
  assert.equal(real.machine.name,'zy-windows-02');
  assert.deepEqual(real.agents.map(peer=>peer.id),['governor','worker-01','worker-02','worker-03','worker-04']);
  assert.ok(real.invocations.some(call=>call.peer==='governor' && call.verified_model==='gpt-6.2-sol' && call.verified_effort==='max' && call.read_only_verified));
  assert.equal(workflowStages(definition,real).length,13);
  const realFleet = runtimeFleet(real);
  assert.match(runtimeSummaryMarkup(realFleet), /TPS <strong>未知<\/strong>.*Cost <strong>未知/);
  console.log(`PASS: real ${real.source_id} at ${real.at}, ${real.agents.length} agents, ${real.tasks.length} tasks, ${real.invocations.length} receipts; P0 gate ${real.gates.P0.decision}.`);
}
