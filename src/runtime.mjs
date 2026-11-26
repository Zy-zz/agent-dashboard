export const runtimeSchema = 'vasp-dashboard-runtime-v1';
const staleMs = 30_000;
const healthLabels = {loading:'正在连接',live:'实时',stale:'数据已过期',unavailable:'来源不可用',failed:'采集失败',demo:'静态示例'};
const errorLabels = {
  source_unreachable:'无法连接 Windows 转发端口',
  source_http:'Windows 运行时返回 HTTP 错误',
  source_invalid:'Windows 快照格式不匹配',
  source_stale:'Windows 快照时间已过期',
  source_clock:'Windows 快照时间超前',
  state_too_large:'运行时状态超过大小限制',
  state_missing:'等待采集器生成状态文件',
  state_invalid:'运行时状态格式不匹配',
  collector_stale:'采集器状态文件已过期',
  dashboard_unreachable:'无法连接本地看板接口',
  dashboard_http:'本地看板接口返回 HTTP 错误',
};
const cliLabels = {
  submitted:'已提交',working:'运行中',completed:'CLI 已完成',failed:'失败',
  canceled:'已取消','input-required':'等待输入',rejected:'被拒绝',unknown:'未知',
};
const kindLabels = {implementation:'实现',validation:'验证',coordination:'调度',review:'独立审查','model-proof':'模型取证',callback:'回调接收'};
const gateLabels = {passed:'已验收',failed:'验收失败',unknown:'验收未知',planned:'计划中'};
const roleMarks = {coordination:'lead',discovery:'research','scientific-implementation':'test','dashboard-implementation':'build','independent-review':'verify'};
const roleLabels = {idle:'空闲',running:'运行中',submitted:'已提交',completed:'CLI 已完成',failed:'失败',blocked:'受阻',canceled:'已取消',unknown:'未知'};
const usageLabels = {input_tokens:'输入',output_tokens:'输出',cached_input_tokens:'缓存读取',cache_write_input_tokens:'缓存写入',reasoning_output_tokens:'推理输出'};
const peerPattern = /^(?:governor|worker-[0-9]{2})$/;
const taskPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hostPattern = /^zy-[a-z0-9-]{1,20}-[0-9]{2}$/;
const runPattern = /^vasp-personal(?:-[a-z0-9-]{1,24})?$/;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const has = (record, key) => Object.hasOwn(record, key);
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const clock = value => stamp(value) ? `<time datetime="${esc(value)}">${esc(value)}</time>` : '时间未知';

function validRuntimeSnapshot(snapshot) {
  if (!snapshot || !stamp(snapshot.at) || !hostPattern.test(snapshot.machine?.name) || !runPattern.test(snapshot.run_id)) return false;
  const machineId = `a2a:${snapshot.machine.name}`;
  return snapshot.machine.id === machineId && snapshot.source_id === `${machineId}:${snapshot.run_id}` &&
    Array.isArray(snapshot.agents) && snapshot.agents.some(agent => agent?.id === 'governor') &&
    snapshot.agents.every(agent => peerPattern.test(agent?.id)) &&
    Array.isArray(snapshot.tasks) && snapshot.tasks.every(task => taskPattern.test(task?.id) && peerPattern.test(task.owner) && Array.isArray(task.artifact_ids)) &&
    Array.isArray(snapshot.invocations) && snapshot.invocations.every(call => peerPattern.test(call?.peer) && taskPattern.test(call.task_id) && stamp(call.started_at) && Array.isArray(call.usage)) &&
    snapshot.gates && Array.from({length:13}, (_, i) => snapshot.gates[`P${i}`]).every(gate => gate && has(gateLabels, gate.decision) && Array.isArray(gate.evidence));
}

export function runtimeObservation(state, previous = null, now = Date.now()) {
  if (state === undefined) return {status:'unavailable',error:'dashboard_unreachable',checked_at:null,snapshot:previous};
  const valid = state?.schema === runtimeSchema && ['live','stale','unavailable','failed'].includes(state.status) &&
    (state.snapshot === null || validRuntimeSnapshot(state.snapshot)) &&
    (state.snapshot !== null || ['unavailable','failed'].includes(state.status));
  if (!valid) return {status:'failed',error:'state_invalid',checked_at:null,snapshot:previous};
  const observation = {status:state.status,error:state.error,checked_at:state.checked_at,snapshot:state.snapshot ?? previous};
  if (observation.status !== 'live') return observation;
  const age = now - Date.parse(observation.snapshot.at);
  if (age > staleMs) return {...observation,status:'stale',error:'source_stale'};
  if (age < -staleMs) return {...observation,status:'stale',error:'source_clock'};
  if (stamp(observation.checked_at) && now - Date.parse(observation.checked_at) > staleMs) {
    return {...observation,status:'stale',error:'collector_stale'};
  }
  return observation;
}

export async function fetchRuntime(fetcher, previous, now) {
  let response;
  try {
    response = await fetcher();
  } catch {
    return runtimeObservation(undefined, previous, now);
  }
  if (!response.ok && response.status !== 503) return {status:'failed',error:'dashboard_http',checked_at:null,snapshot:previous};
  try {
    const observation = runtimeObservation(await response.json(), previous, now);
    if (response.status === 503 && ['live','stale'].includes(observation.status)) {
      return {status:'failed',error:'state_invalid',checked_at:null,snapshot:previous};
    }
    return observation;
  } catch {
    return runtimeObservation(null, previous, now);
  }
}

export function runtimeStatusMarkup(observation) {
  const {snapshot,checked_at,status,error} = observation;
  const label = has(healthLabels, status) ? healthLabels[status] : healthLabels.failed;
  const errorLabel = has(errorLabels, error) ? errorLabels[error] : '';
  const sourceTime = status === 'live' ? '源时间' : '最近快照';
  return `<strong class="source-health ${esc(status)}">${label}</strong>${errorLabel ? `<span>${errorLabel}</span>` : ''}` +
    (snapshot ? `<code>${esc(snapshot.source_id)}</code><span>${sourceTime} ${clock(snapshot.at)}</span>` : '') +
    (checked_at ? `<span>采集时间 ${clock(checked_at)}</span>` : '');
}

export function runtimeTaskTitle(task) {
  const kind = has(kindLabels, task.type) ? kindLabels[task.type] : '任务';
  return task.stage ? `${task.stage} ${kind}` : kind;
}

function roleState(tasks) {
  const active = ['working','submitted','input-required'].map(state => tasks.find(task => task.state === state)).find(Boolean);
  const current = active ?? tasks[0];
  const states = {working:'running',submitted:'submitted',completed:'completed',failed:'failed',canceled:'canceled','input-required':'blocked',rejected:'failed'};
  return {state:current ? (has(states,current.state) ? states[current.state] : 'unknown') : 'idle',
    task:current ? runtimeTaskTitle(current) : '暂无任务'};
}

export function runtimeFleet(snapshot) {
  const data = {mode:'runtime',sourceId:snapshot?.source_id,meta:{code:snapshot?.run_id ?? 'VASP'},
    machines:[],clusters:[],roles:[],agents:[],tasks:[],calls:[],edges:[],snapshot};
  if (!snapshot) return data;
  const machine = {...snapshot.machine,status:'online',os:snapshot.machine.os ?? '系统未知'};
  const source = snapshot.source_id;
  const cluster = {id:source,machine_id:machine.id,name:'VASP 个人复刻',runtime:`A2A ${snapshot.protocol}`,run_id:snapshot.run_id};
  const roleId = peer => `${source}:role:${peer}`;
  data.machines.push(machine);
  data.clusters.push(cluster);
  data.tasks = [...snapshot.tasks].sort((a,b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? ''))).map(task => ({
    ...task,id:`${source}:task:${task.id}`,task_id:task.id,role:roleId(task.owner),name:runtimeTaskTitle(task),cluster_id:cluster.id,run_id:snapshot.run_id,
  }));
  for (const peer of snapshot.agents) {
    const id = roleId(peer.id);
    const tasks = data.tasks.filter(task => task.owner === peer.id);
    const calls = snapshot.invocations.filter(call => call.peer === peer.id).sort((a,b) => b.started_at.localeCompare(a.started_at));
    const state = roleState(tasks);
    data.roles.push({
      id,peer:peer.id,name:peer.id,initial:peer.id === 'governor' ? 'G' : peer.id.slice(-2),
      brief:peer.role ?? '职责未知',kind:has(roleMarks,peer.role) ? roleMarks[peer.role] : 'build',
      runtime:cluster.runtime,machine_id:machine.id,cluster_id:cluster.id,calls,tasks,...state,
    });
    data.agents.push({id:`${source}:agent:${peer.id}`,role_id:id,alias:peer.id,state:state.state,machine_id:machine.id,cluster_id:cluster.id});
  }
  const peers = new Set(snapshot.agents.map(peer => peer.id));
  const links = new Map();
  for (const task of snapshot.tasks) {
    if (task.source_peer === task.owner || !peers.has(task.source_peer) || !peers.has(task.owner)) continue;
    const callback = task.type === 'callback';
    const kind = callback ? 'message' : 'delegates';
    const key = `${task.source_peer}:${task.owner}:${kind}`;
    links.set(key, {from:roleId(task.source_peer),to:roleId(task.owner),kind,label:callback ? '完成回调' : '任务分派',feedback:callback});
  }
  data.edges = [...links.values()];
  return data;
}

export function callbackSummary(task, tasks) {
  if (!task.callback_peer) return null;
  const taskId = task.task_id ?? task.id;
  const target = tasks.find(candidate => candidate.type === 'callback' && candidate.owner === task.callback_peer &&
    candidate.source_peer === task.owner && candidate.source_task_id === taskId);
  if (target) return `${task.callback_peer} · 接收任务 ${target.task_id ?? target.id} · ${has(cliLabels,target.state) ? cliLabels[target.state] : cliLabels.unknown}`;
  const status = ['submitted','working','input-required'].includes(task.state) ? '等待任务结束' : '送达状态未知';
  return `${task.callback_peer} · ${status}`;
}

function taskStateMarkup(task) {
  const state = has(cliLabels, task.state) ? task.state : 'unknown';
  return `<span class="task-state ${state === 'working' ? 'running' : state}" title="${state}">${cliLabels[state]}</span>`;
}

function runtimeTaskList(tasks, allTasks) {
  if (!tasks.length) return '<p class="runtime-none">暂无已分配任务</p>';
  return `<ul class="runtime-items">${tasks.map(task => {
    const callback = callbackSummary(task, allTasks);
    return `<li><div class="runtime-task-line"><strong>${esc(runtimeTaskTitle(task))} · ${esc(task.owner)}</strong>${taskStateMarkup(task)}</div>` +
      `<code>${esc(task.task_id ?? task.id)}</code><div>更新 ${clock(task.updated_at)}</div>` +
      (task.source_peer ? `<div>来源 ${esc(task.source_peer)}${task.source_task_id ? ` · <code>${esc(task.source_task_id)}</code>` : ''}</div>` : '') +
      (task.review_of_task_id ? `<div>审查对象 <code>${esc(task.review_of_task_id)}</code></div>` : '') +
      (callback ? `<div>完成回调 ${esc(callback)}</div>` : '') + '</li>';
  }).join('')}</ul>`;
}

function callLabel(call) {
  if (call?.verified_model && call.verified_effort) return `${call.verified_model} · ${call.verified_effort} · 已验证`;
  if (call?.requested_model || call?.requested_effort) return `${call.requested_model ?? '模型未知'} · ${call.requested_effort ?? '力度未知'} · 已请求`;
  return '模型与力度未知';
}

function runtimeCalls(calls) {
  if (!calls.length) return '<p class="runtime-none">暂无调用回执</p>';
  return `<ul class="runtime-items">${calls.map(call => {
    const usage = call.usage.map(event => Object.entries(usageLabels)
      .filter(([key]) => Number.isSafeInteger(event?.[key]) && event[key] >= 0)
      .map(([key,label]) => `${label} ${event[key].toLocaleString()}`).join(' · ')).filter(Boolean);
    return `<li><strong>${esc(callLabel(call))}</strong><div>开始 ${clock(call.started_at)}</div>` +
      (call.finished_at ? `<div>结束 ${clock(call.finished_at)}</div>` : '') +
      (call.read_only_verified ? '<div>只读沙箱已验证</div>' : '') +
      (usage.length ? usage.map(counts => `<div>${counts}</div>`).join('') : '<div>令牌用量未知</div>') +
      `<code>${esc(call.reference)}</code></li>`;
  }).join('')}</ul>`;
}

export function runtimeSummaryMarkup(data) {
  if (!data.snapshot) return '';
  const gates = Object.values(data.snapshot.gates);
  const passed = Object.entries(data.snapshot.gates).filter(([id,gate]) => ['P0','P1','P2','P3'].includes(id) && gate.decision === 'passed').length;
  const active = data.roles.filter(role => role.state === 'running').length;
  const completed = data.tasks.filter(task => task.state === 'completed').length;
  return `<span class="summary-accepted" title="流程验收">验收 <strong>${passed}/${gates.length}</strong></span>` +
    `<span title="CLI 已完成任务">CLI <strong>${completed}/${data.tasks.length}</strong></span>` +
    `<span title="运行中角色">运行 <strong>${active}</strong></span>` +
    '<span>TPS <strong>未知</strong></span><span>Cost <strong>未知</strong></span>';
}

export function runtimeRoleMarkup(role, data, {expanded, showTasks, related, matched, color}) {
  const state = roleLabels[role.state];
  const tasks = role.tasks;
  const details = expanded ? `<div class="node-inline runtime-node-detail">` +
    `<section class="node-section"><h3 class="node-section-title">任务与回调</h3>${runtimeTaskList(tasks,data.tasks)}</section>` +
    `<section class="node-section section-instances"><h3 class="node-section-title">运行实例</h3><div>${esc(role.peer)} · ${esc(role.brief)}</div><code>${esc(data.agents.find(agent => agent.role_id === role.id)?.id)}</code></section>` +
    `<section class="node-section section-usage"><h3 class="node-section-title">模型与令牌</h3>${runtimeCalls(role.calls)}</section></div>` : '';
  const overview = showTasks && !expanded ? `<div class="overview-tasks">${tasks.map(task =>
    `<button class="overview-task" data-jump-task="${esc(task.id)}"><span class="task-title">${esc(task.name)}</span>${taskStateMarkup(task)}</button>`).join('')}</div>` : '';
  return `<article class="flow-node runtime-role state-${role.state} ${showTasks && !expanded ? 'tasks-visible' : ''} ${expanded ? 'expanded selected' : ''} ${related ? '' : 'unrelated'} ${matched ? '' : 'search-miss'}" ` +
    `data-role-id="${esc(role.id)}" style="--role-accent:${color.accent};--role-line:${color.line}" aria-label="${esc(role.name)} 角色">` +
    `<button class="node-trigger" data-open-role="${esc(role.id)}" aria-expanded="${expanded}" aria-label="${esc(role.name)} 角色详情">` +
    `<div class="node-head"><span class="node-mark">${esc(role.initial)}</span><span class="node-name">${esc(role.name)}</span><span class="node-state ${role.state}">${state}</span></div>` +
    `<div class="node-current" title="${esc(role.brief)}">${esc(role.task)} · ${esc(role.brief)}</div>` +
    `<div class="node-current runtime-model">${esc(callLabel(role.calls[0]))}</div>` +
    '<div class="node-metrics"><span class="metric-tps"><small>TPS</small><b>未知</b></span><span class="metric-cost"><small>Cost</small><b>未知</b></span>' +
    `<span class="metric-progress"><small>CLI 完成</small><b>${tasks.filter(task => task.state === 'completed').length}/${tasks.length}</b></span></div></button>` +
    (expanded ? '<button class="node-close" data-close-node aria-label="收起角色详情">×</button>' + details : overview) + '</article>';
}

export function workflowStages(definition, snapshot) {
  return definition.map(stage => {
    const gate = snapshot?.gates[stage.id] ?? null;
    const tasks = snapshot?.tasks.filter(task => task.stage === stage.id) ?? [];
    const invocations = snapshot?.invocations ?? [];
    const taskIds = new Set(tasks.map(task => task.id));
    const evidence = [...new Set([
      ...(gate?.evidence ?? []),
      ...tasks.flatMap(task => task.artifact_ids.map(id => `artifact:${id}`)),
      ...invocations.filter(call => taskIds.has(call.task_id)).map(call => call.reference),
    ])];
    return {...stage,gate,status:stage.authorized ? (gate?.decision ?? 'unknown') : 'planned',tasks,evidence};
  });
}

export function workflowDiagram(stages, selected, columns = 5) {
  const width = columns * 200;
  const height = Math.ceil(stages.length / columns) * 96;
  const points = new Map(stages.map((stage,index) => {
    const row = Math.floor(index / columns), offset = index % columns;
    const column = row % 2 ? columns - offset - 1 : offset;
    return [stage.id,{x:column * 200 + 100,y:row * 96 + 48}];
  }));
  const edges = stages.flatMap(stage => stage.depends.map(dep => {
    const from = points.get(dep), to = points.get(stage.id);
    const dx = to.x - from.x, dy = to.y - from.y;
    const margin = Math.min(dx === 0 ? Infinity : 87 / Math.abs(dx),dy === 0 ? Infinity : 36 / Math.abs(dy));
    return `<line data-workflow-edge="${esc(dep)}-${esc(stage.id)}" x1="${from.x + dx * margin}" y1="${from.y + dy * margin}" x2="${to.x - dx * margin}" y2="${to.y - dy * margin}" marker-end="url(#workflow-arrow)"/>`;
  })).join('');
  const nodes = stages.map(stage => {
    const point = points.get(stage.id);
    return `<button class="workflow-node ${stage.status}" data-workflow-stage="${esc(stage.id)}" aria-pressed="${stage.id === selected}" aria-controls="workflow-detail" ` +
      `style="left:${point.x / width * 100}%;top:${point.y}px;width:${87 / columns}%">` +
      `<span><b>${esc(stage.id)}</b><small>${esc(gateLabels[stage.status])}</small></span><strong>${esc(stage.name)}</strong></button>`;
  }).join('');
  return `<div class="workflow-map" style="height:${height}px">` +
    `<svg role="img" aria-label="阶段依赖箭头" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">` +
    '<defs><marker id="workflow-arrow" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z"/></marker></defs>' +
    `${edges}</svg>${nodes}</div>`;
}

export function workflowDetail(stage, allTasks = []) {
  if (!stage) return '';
  const gate = stage.gate;
  return `<div class="workflow-detail-head"><h3>${esc(stage.id)} ${esc(stage.name)}</h3><span>${esc(stage.phase)} · ${esc(gateLabels[stage.status])}</span></div>` +
    `<div class="workflow-detail-grid"><section><h4>验收条件</h4><p>${esc(stage.criterion)}</p>` +
    `<h4>前置阶段</h4><p>${stage.depends.length ? stage.depends.map(esc).join('、') : '无'}</p>` +
    (gate?.at ? `<h4>验收决定</h4><p>${clock(gate.at)}</p>` : '') +
    (gate?.review_task_id ? `<p>独立审查 <code>${esc(gate.review_task_id)}</code></p>` : '') +
    `</section><section><h4>已分配的 CLI 任务</h4>${runtimeTaskList(stage.tasks,allTasks)}</section>` +
    '<section><h4>证据引用</h4>' +
    (stage.evidence.length ? `<ul class="runtime-items workflow-evidence">${stage.evidence.map(ref => `<li><code>${esc(ref)}</code></li>`).join('')}</ul>` : '<p class="runtime-none">暂无可显示的引用</p>') +
    '</section></div>';
}
