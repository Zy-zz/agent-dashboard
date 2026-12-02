import {fleetScenario,scopeSummary,roleHasIssue,summary,metricSeries} from './model.mjs';
import {wheelCamera} from './layout.mjs';
import {altiumSchema,altiumWorkflowStages,enviSchema,enviWorkflowStages,tecplotSchema,oss4Schema,callbackSummary,fetchRuntime,runtimeConnection,runtimeExecutionState,runtimeFleet,runtimeSchema,runtimeUsageStats,runtimeUsageReadout,runtimeChartSeries,runtimeChartTracks,runtimeIdentity,runtimeAssignment,assignmentPreview,runtimeTechnicalMarkup,workflowStages,runtimeCallRate} from './runtime.mjs';

(() => {
const rootEl = document.documentElement;
const liveMode = rootEl.dataset.runtimeMode === 'live';
const vaspEnabled = liveMode && rootEl.dataset.vasp !== 'off';
const altiumEnabled = liveMode && rootEl.dataset.altium === 'live';
const enviEnabled = liveMode && rootEl.dataset.envi === 'live';
const tecplotEnabled = liveMode && rootEl.dataset.tecplot === 'live';
const oss4Enabled = liveMode && rootEl.dataset.oss4 === 'live';
const workflowDef = JSON.parse(document.getElementById('workflow-definition')?.textContent || '[]');

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtUsd = v => Number.isFinite(v) ? '$' + v.toFixed(2) : '未知';
const fmtUsdExact = v => Number.isFinite(v) ? '$' + (v > 0 && v < 1e-6 ? v.toExponential(2) : v.toFixed(6)) : '未知';
const fmtTok = v => !Number.isFinite(v) ? '未知' : v >= 1e6 ? (v/1e6).toFixed(2)+'M' : v >= 1e3 ? (v/1e3).toFixed(1)+'k' : String(v);
const shortTimeFmt = new Intl.DateTimeFormat('zh-CN', {hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const shortDateTimeFmt = new Intl.DateTimeFormat('zh-CN', {month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const shortTime = iso => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? shortTimeFmt.format(ms) : '—';
};
const shortDateTime = iso => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? shortDateTimeFmt.format(ms) : '未知';
};
const quotaTone = q => !q || !Number.isFinite(q.remaining_percent) ? '' : q.remaining_percent < 15 ? 'danger' : q.remaining_percent < 40 ? 'warn' : 'ok';
const quotaPctText = q => !q || !Number.isFinite(q.remaining_percent) ? '—' : (Number.isInteger(q.remaining_percent) ? q.remaining_percent.toFixed(0) : q.remaining_percent.toFixed(1)) + '%';
const quotaTooltip = q => {
  if (!q || !Number.isFinite(q.remaining_percent)) return 'Codex Weekly 余额未知';
  const used = Number.isFinite(q.used_percent) ? (Number.isInteger(q.used_percent) ? q.used_percent.toFixed(0) : q.used_percent.toFixed(1)) + '%' : '未知';
  return `Codex Weekly 剩余 ${quotaPctText(q)}（已用 ${used}）`
    + (q.plan_type ? ` · ${q.plan_type}` : '')
    + (q.resets_at ? ` · 重置 ${shortDateTime(q.resets_at)}` : '')
    + (q.observed_at ? ` · 观测 ${shortTime(q.observed_at)}` : '');
};
const quotaColor = q => !q || !Number.isFinite(q.remaining_percent) ? 'rgba(255,255,255,0.22)' : q.remaining_percent < 15 ? '#f87171' : q.remaining_percent < 40 ? '#f59e0b' : '#34d399';
function quotaRingSvg(q, size = 34, stroke = 3.2) {
  const vb = 40, r = 15.5, c = 2 * Math.PI * r;
  const hasVal = q && Number.isFinite(q.remaining_percent);
  const pct = hasVal ? Math.max(0, Math.min(100, q.remaining_percent)) : 0;
  const dashOffset = c * (1 - pct / 100);
  const col = quotaColor(q);
  const label = hasVal ? (Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(0)) + '%' : '—';
  const txtFill = hasVal ? '#e8edf5' : '#64748b';
  return `<svg class="quota-ring-svg" width="${size}" height="${size}" viewBox="0 0 ${vb} ${vb}" aria-hidden="true">
    <circle cx="20" cy="20" r="${r}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="${stroke}"/>
    ${hasVal ? `<circle cx="20" cy="20" r="${r}" fill="none" stroke="${col}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 20 20)"/>` : ''}
    <text x="20" y="20.5" text-anchor="middle" dominant-baseline="central" fill="${txtFill}" font-family="var(--font-mono)" font-size="10" font-weight="600">${label}</text>
  </svg>`;
}
const peerColors = {governor:'#d4a359','worker-01':'#5eb1ef','worker-02':'#58c29a','worker-03':'#9b8ce8','worker-04':'#d87fa3','worker-05':'#f28c52'};
const statusZh = s => ({running:'运行中',working:'运行中',completed:'已完成',failed:'失败',blocked:'受阻',submitted:'已提交',waiting:'等待中',idle:'空闲',queued:'待开始',canceled:'已取消',unconfirmed:'状态未确认'}[s] || '未知');
const gateZh = s => ({passed:'已验收',verified:'已验证',accepted_bounded:'限定验收',failed:'验收失败',repair_in_progress:'整改中',in_progress:'推进中',active:'当前推进',awaiting_dependency:'等待前置',prerequisite_unpassed:'前置未过',unknown:'待验收',planned:'计划中'}[s] || s);
const roleZh = b => ({coordination:'统筹调度',discovery:'原版取证','scientific-implementation':'科学计算内核','dashboard-implementation':'界面与看板','independent-review':'独立复核',implementation:'核心实现',validation:'验证测试',review:'独立审查'}[b] || b || '执行实例');

const ui = {
  scope: 'all',
  view: 'topology',
  selectedType: null,
  selectedId: null,
  openQuotaKey: null,
  groupFilter: {},
  groupBarScroll: {},
  railScroll: {},
  expandedTasks: new Set(),
  inspectorTab: 'tasks',
  inspectorOpen: true,
  dockCollapsed: false,
  dockWide: false,
  dockPos: null,
  dockUserDragged: false,
  dockMachine: null,
  dockPeer: 'all',
  dockRange: 'all',
  hiddenChartSeries: new Set(),
  selectedChartSeries: null,
  activeZone: 'canvas',
  layers: {dispatch: true, callback: true, dep: false},
  hoverAgentId: null,
  cam: {x: 0, y: 0, scale: 1},
  bounds: {width: 1120, height: 540},
  activePointer: false,
  deferredRefresh: false,
};

let obs = {
  vasp: vaspEnabled ? {status: 'loading', error: null, checked_at: null, snapshot: null} : (!liveMode ? {status: 'demo', error: null, checked_at: null, snapshot: null} : null),
  altium: altiumEnabled ? {status: 'loading', error: null, checked_at: null, snapshot: null} : null,
  envi: enviEnabled ? {status: 'loading', error: null, checked_at: null, snapshot: null} : null,
  tecplot: tecplotEnabled ? {status: 'loading', error: null, checked_at: null, snapshot: null} : null,
  oss4: oss4Enabled ? {status: 'loading', error: null, checked_at: null, snapshot: null} : null,
};
let fleet = liveMode ? runtimeFleet(null, workflowDef) : fleetScenario();
let cachedMachines = null;
function invalidateMachines() { cachedMachines = null; }
let lastKeys = {vasp: null, altium: null, envi: null, tecplot: null, oss4: null};
let lastSnaps = {vasp: null, altium: null, envi: null, tecplot: null, oss4: null};
let lastStatusSig = {vasp: '', altium: '', envi: '', tecplot: '', oss4: ''};
let pollTimer = null;
let oss4Dream = null;
let dreamFilter = 'all';
let dreamPollTimer = null;

function showToast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2100);
}

/* ================= NORMALIZE LIVE / DEMO MACHINES ================= */
function classifyStageStatus(st, isCurrent) {
  if (['passed', 'verified', 'accepted_bounded'].includes(st.status)) return 'passed';
  if (['failed', 'repair_in_progress'].includes(st.status)) return 'repair';
  if (st.status === 'in_progress' || isCurrent) return 'active';
  if (st.status === 'planned' || st.authorized === false) return 'planned';
  return 'authorized';
}

function peerSparkline(calls, nowMs) {
  const series = runtimeChartSeries(calls, null, nowMs);
  if (!series.length) return null;
  const pts = series.map(p => p.rate).filter(r => Number.isFinite(r));
  if (!pts.length) return null;
  if (pts.length <= 8) return pts;
  const out = [];
  for (let i = 0; i < 8; i++) out.push(pts[Math.floor((i * (pts.length - 1)) / 7)]);
  return out;
}

function buildAlertItems(mKey, stages, roles, connection) {
  const items = [];
  if (connection.attention) {
    items.push({kind: 'health', id: mKey, tag: '连接', title: connection.label, detail: connection.detail});
  }
  for (const st of stages) {
    if (st.uiStatus !== 'repair') continue;
    const activeTasks = (st.tasks || []).filter(t => t.state === 'working' || t.state === 'submitted' || t.state === 'failed' || t.state === 'blocked');
    const gateNote = st.gate?.decision && st.gate.decision !== 'unknown'
      ? `门禁：${gateZh(st.gate.decision)}${st.gate.at ? ' (' + shortDateTime(st.gate.at) + ')' : ''}`
      : `状态：${gateZh(st.status)}`;
    const workNote = activeTasks.length
      ? '任务记录：' + activeTasks.slice(0, 3).map(t => `${t.owner} ${t.name}`).join('；')
      : (st.criterion || '等待复审或整改提交');
    items.push({
      kind: 'stage',
      id: `${mKey}:${st.id}`,
      tag: st.id,
      title: `${st.id} ${gateZh(st.status)} · ${st.name}`,
      detail: `${gateNote} · ${workNote}`,
    });
  }
  for (const r of roles) {
    if (!roleHasIssue(r)) continue;
    items.push({
      kind: 'agent',
      id: r.id,
      tag: r.peer,
      title: `${r.name} ${statusZh(r.state)}`,
      detail: r.liveTask || '执行异常',
    });
  }
  return items;
}

function buildLiveMachines() {
  const list = [];
  const specs = [
    ...(vaspEnabled ? [{key: 'vasp', label: 'VASP', obs: obs.vasp, snapshot: fleet.snapshot, link: null}] : []),
    ...(altiumEnabled ? [{key: 'altium', label: 'Altium', obs: obs.altium, snapshot: fleet.altium, link: null}] : []),
    ...(enviEnabled ? [{key: 'envi', label: 'ENVI', obs: obs.envi, snapshot: fleet.envi, link: null}] : []),
    ...(tecplotEnabled ? [{key: 'tecplot', label: 'Tecplot', obs: obs.tecplot, snapshot: fleet.tecplot, link: null}] : []),
    ...(oss4Enabled ? [{key: 'oss4', label: 'OSS4·222', obs: obs.oss4, snapshot: fleet.oss4, link: null}] : []),
  ];

  for (const sp of specs) {
    const snap = sp.snapshot;
    const connection = runtimeConnection(sp.obs);
    const shortHost = snap?.machine?.name?.replace(/^zy-windows-/, 'win-').replace(/^CRUCIBLE-/, '') || sp.label;
    if (!snap) {
      list.push({
        key: sp.key, label: sp.label, shortLabel: sp.label,
        name: sp.label, host: '等待连接', os: sp.obs?.status === 'loading' ? '连接中…' : '来源不可用',
        protocol: 'A2A', runId: '—', health: sp.obs?.status || 'unavailable', error: sp.obs?.error,
        connection,
        sourceTime: '—', collectTime: shortTime(sp.obs?.checked_at), link: sp.link,
        stages: [], currentStage: '—', acceptedStages: 0, totalStages: 0,
        tasksDone: 0, tasksTotal: 0, tps: null, cost: null, costPartial: false, coverage: '0/0',
        codexWeekly: null,
        alerts: connection.attention ? 1 : 0,
        alertItems: buildAlertItems(sp.key, [], [], connection),
        roles: [], calls: [], pricing: null, nowMs: Date.now(),
      });
      continue;
    }

    const clusterId = snap.source_id;
    const cluster = fleet.clusters.find(c => c.id === clusterId) || {name: sp.label, runtime: 'A2A', run_id: snap.run_id};
    const mRoles = fleet.roles.filter(r => r.cluster_id === clusterId);
    const allMachineTasks = fleet.tasks.filter(t => t.cluster_id === clusterId);
    const allMachineCalls = sp.key === 'altium' ? fleet.altiumCalls : fleet.calls.filter(c => c.cluster_id === clusterId);
    const pricing = sp.key === 'altium' ? {source: 'altium_responses'} : snap.pricing;
    const rawStages = sp.key === 'altium'
      ? altiumWorkflowStages(snap, allMachineTasks)
      : ['envi', 'tecplot', 'oss4'].includes(sp.key)
        ? enviWorkflowStages(snap, allMachineTasks)
        : workflowStages(workflowDef, snap, allMachineTasks);

    const passedCount = rawStages.filter(s => ['passed', 'verified', 'accepted_bounded'].includes(s.status)).length;
    const currentRaw = rawStages.find(s => ['repair_in_progress', 'failed', 'in_progress'].includes(s.status))
      || rawStages.find(s => s.authorized !== false && !['passed', 'verified', 'accepted_bounded'].includes(s.status) && s.depends.every(d => ['passed', 'verified', 'accepted_bounded'].includes(rawStages.find(x => x.id === d)?.status)))
      || rawStages.at(-1)
      || rawStages[0];

    const stages = rawStages.map(st => ({
      ...st,
      uiStatus: classifyStageStatus(st, currentRaw && st.id === currentRaw.id),
      owner: st.tasks?.[0]?.owner || 'governor',
    }));

    const rawGroups = Array.isArray(snap.groups) ? snap.groups : [];
    // Legacy records still belong to the source's first group, regardless of display order.
    const defaultGroupId = rawGroups[0]?.id || null;
    const groups = rawGroups.map(g => {
      const gTasks = allMachineTasks.filter(t => (t.group_id || defaultGroupId) === g.id);
      const gCalls = allMachineCalls.filter(c => (c.group_id || defaultGroupId) === g.id);
      const gStats = runtimeUsageStats(gCalls);
      const gReadout = runtimeUsageReadout(gStats, pricing);
      return {
        ...g,
        tasksDone: gTasks.filter(t => t.state === 'completed').length,
        tasksTotal: gTasks.length,
        tps: gStats.rate,
        cost: gStats.cost,
        costPartial: gReadout.cost.startsWith('部分'),
        coverage: gReadout.coverage,
        calls: gCalls,
        tasks: gTasks,
      };
    }).sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
    const defaultFilter = groups[0]?.id || 'all';
    const rawFilter = ui.groupFilter[sp.key] || defaultFilter;
    const activeGroupFilter = rawFilter === 'all' || groups.some(g => g.id === rawFilter) ? rawFilter : defaultFilter;
    if (activeGroupFilter !== rawFilter) ui.groupFilter[sp.key] = activeGroupFilter;

    const mTasks = activeGroupFilter === 'all'
      ? allMachineTasks
      : allMachineTasks.filter(t => (t.group_id || defaultGroupId) === activeGroupFilter);
    const mCalls = activeGroupFilter === 'all'
      ? allMachineCalls
      : allMachineCalls.filter(c => (c.group_id || defaultGroupId) === activeGroupFilter);

    const totalStats = runtimeUsageStats(allMachineCalls);
    const totalReadout = runtimeUsageReadout(totalStats, pricing);
    const stats = activeGroupFilter === 'all' ? totalStats : runtimeUsageStats(mCalls);
    const readout = activeGroupFilter === 'all' ? totalReadout : runtimeUsageReadout(stats, pricing);
    const nowMs = Date.parse(snap.at) || Date.now();

    const roles = mRoles.map(r => {
      const roleTasks = activeGroupFilter === 'all'
        ? r.tasks
        : r.tasks.filter(t => (t.group_id || defaultGroupId) === activeGroupFilter);
      const roleCalls = activeGroupFilter === 'all'
        ? r.calls
        : r.calls.filter(c => (c.group_id || defaultGroupId) === activeGroupFilter);
      const peerCalls = sp.key === 'altium' ? mCalls.filter(c => c.peer === r.peer) : roleCalls;
      const pStats = runtimeUsageStats(peerCalls);
      const useAltiumAggregate = Boolean(r.altium) && activeGroupFilter === 'all';
      const pReadout = useAltiumAggregate
        ? runtimeUsageReadout({
            rate: r.altium.tps ?? pStats.rate,
            cost: (Number.isFinite(pStats.cost) && pStats.priced > (r.altium.priced_responses || 0)) ? pStats.cost : (r.altium.cost_usd ?? pStats.cost),
            count: Math.max(r.altium.response_count || 0, pStats.count),
            measured: Math.max(r.altium.timed_responses || 0, pStats.measured),
            priced: Math.max(r.altium.priced_responses || 0, pStats.priced),
          }, pricing)
        : runtimeUsageReadout(pStats, pricing);

      const effectiveCost = useAltiumAggregate
        ? ((Number.isFinite(pStats.cost) && pStats.priced > (r.altium.priced_responses || 0)) ? pStats.cost : (r.altium.cost_usd ?? pStats.cost))
        : pStats.cost;
      const effectiveTps = useAltiumAggregate ? (r.altium.tps ?? pStats.rate) : pStats.rate;
      const activeTask = roleTasks.find(t => t.state === 'working') || roleTasks[0];
      const doneCnt = roleTasks.filter(t => t.state === 'completed').length;
      const derivedState = activeGroupFilter === 'all'
        ? r.state
        : (() => {
            const act = ['working', 'submitted', 'input-required'].map(st => roleTasks.find(t => t.state === st)).find(Boolean) || roleTasks[0];
            return act ? ({working:'running',submitted:'submitted',completed:'completed',failed:'failed',canceled:'canceled','input-required':'blocked',rejected:'failed'}[act.state] || 'unknown') : 'idle';
          })();
      const verifiedCall = (roleCalls.length ? roleCalls : r.calls).find(c => c.verified_model || c.requested_model);
      const modelStr = r.altium
        ? [r.altium.model, r.altium.effort].filter(Boolean).join(' · ') || '模型未知'
        : (r.oss4 || r.tecplot || r.envi)
          ? [(r.oss4 || r.tecplot || r.envi).model, (r.oss4 || r.tecplot || r.envi).effort].filter(Boolean).join(' · ') || '模型未知'
          : [verifiedCall?.verified_model || verifiedCall?.requested_model, verifiedCall?.verified_effort || verifiedCall?.requested_effort].filter(Boolean).join(' · ') || '模型未知';
      const verified = r.altium ? Boolean(r.altium.model_observed) : Boolean(verifiedCall?.verified_model);

      return {
        ...r,
        tasks: roleTasks,
        calls: roleCalls,
        state: runtimeExecutionState(derivedState, connection),
        machineKey: sp.key,
        glyph: r.initial || (r.peer === 'governor' ? 'G' : r.peer.slice(-2)),
        color: peerColors[r.peer] || '#5eb1ef',
        roleLabel: roleZh(r.brief),
        stage: activeTask?.stage || currentRaw?.id || '—',
        liveTask: activeTask?.name || (activeGroupFilter === 'all' ? r.task : '该组暂无任务') || '暂无任务',
        tps: Number.isFinite(effectiveTps) ? effectiveTps : null,
        cost: Number.isFinite(effectiveCost) ? effectiveCost : null,
        costPartial: pReadout.cost.startsWith('部分'),
        rateTitle: pReadout.rateTitle,
        costTitle: pReadout.costTitle,
        tasksDone: doneCnt,
        tasksTotal: roleTasks.length,
        spark: peerSparkline(peerCalls, nowMs),
        peerCalls,
        stats: pStats,
        modelStr,
        verified,
        dispatchesIn: roleTasks.filter(t => t.type !== 'callback' && t.source_peer && t.source_peer !== r.peer).length,
        callbacksOut: mTasks.filter(t => t.type === 'callback' && t.source_peer === r.peer).length,
      };
    });

    const alertItems = buildAlertItems(sp.key, stages, roles, connection);
    list.push({
      key: sp.key,
      label: `${sp.label} · ${shortHost}${connection.historical ? ' · ' + connection.label : ''}`,
      sourceId: clusterId,
      connection,
      shortLabel: sp.label,
      name: cluster.name,
      host: snap.machine.name,
      os: `${snap.machine.os || '系统未知'} · ${roles.length} 实例`,
      protocol: cluster.runtime,
      runId: snap.run_id,
      health: sp.obs?.status || 'live',
      stopped: sp.obs?.error === 'source_stopped',
      error: sp.obs?.error,
      sourceTime: shortTime(snap.at),
      collectTime: shortTime(sp.obs?.checked_at),
      link: sp.link,
      stages,
      currentStage: currentRaw?.id || '—',
      acceptedStages: passedCount,
      totalStages: stages.length,
      tasksDone: mTasks.filter(t => t.state === 'completed').length,
      tasksTotal: mTasks.length,
      totalTasksDone: allMachineTasks.filter(t => t.state === 'completed').length,
      totalTasksTotal: allMachineTasks.length,
      tps: stats.rate,
      cost: stats.cost,
      totalTps: totalStats.rate,
      totalCost: totalStats.cost,
      costPartial: readout.cost.startsWith('部分'),
      coverage: readout.coverage,
      rateTitle: readout.rateTitle,
      costTitle: activeGroupFilter === 'all'
        ? readout.costTitle
        : `${readout.costTitle} · 整机累计 ${fmtUsd(totalStats.cost)}`,
      codexWeekly: snap.codex_weekly || null,
      alerts: alertItems.length,
      alertItems,
      roles,
      calls: mCalls,
      allCalls: allMachineCalls,
      groups,
      activeGroupId: snap.active_group_id || null,
      selectedGroupId: activeGroupFilter,
      pricing,
      nowMs,
    });
  }
  return list;
}

function buildDemoMachines() {
  const s = fleet;
  return s.machines.map((m, idx) => {
    const cluster = s.clusters.find(c => c.machine_id === m.id) || {id: m.id, name: m.name, runtime: 'SDK', run_id: 'DEMO'};
    const mRoles = s.roles.filter(r => r.machine_id === m.id);
    const mTasks = s.tasks.filter(t => t.cluster_id === cluster.id);
    const sc = scopeSummary(s, {machineId: m.id});
    const mSeries = metricSeries(s, {minutes: null});
    const stages = mTasks.map(t => ({
      id: t.id, name: t.name, phase: t.milestone || '执行', status: t.state,
      uiStatus: t.state === 'accepted' ? 'passed' : t.state === 'blocked' ? 'repair' : t.state === 'running' ? 'active' : t.state === 'queued' ? 'planned' : 'authorized',
      criterion: t.criterion || '', depends: t.depends || [], evidence: t.evidence ? [t.evidence] : [],
      tasks: [t], owner: t.role, gate: null,
    }));
    const roles = mRoles.map((r, ri) => {
      const rSum = summary(s, r.id);
      const rTasks = mTasks.filter(t => t.role === r.id);
      return {
        ...r,
        peer: r.id,
        machineKey: m.id,
        glyph: r.initial,
        color: Object.values(peerColors)[ri % 5],
        roleLabel: r.runtime || 'Agent',
        stage: rTasks[0]?.id || 'M1',
        liveTask: r.task,
        tps: r.state === 'running' ? 48.2 : r.state === 'completed' ? 41.5 : null,
        cost: rSum.cost,
        costPartial: rSum.unknownCost > 0,
        rateTitle: '示例吞吐',
        costTitle: `已计价 ${fmtUsd(rSum.cost)}`,
        tasksDone: rSum.accepted,
        tasksTotal: rSum.tasks,
        spark: r.state === 'queued' ? null : [32, 38, 41, 45, 43, 47, 46, 48],
        peerCalls: [],
        stats: {count: rSum.calls, measured: rSum.calls, priced: rSum.priced, rate: 45, cost: rSum.cost,
          counts: {input_tokens:{total:rSum.input},cached_input_tokens:{total:rSum.cache},output_tokens:{total:rSum.output},reasoning_output_tokens:{total:Math.round(rSum.output*0.3)}}},
        modelStr: r.model || '模型 A',
        verified: true,
        tasks: rTasks.map((t, ti) => ({...t, uiIndex: ti, owner: r.name, updated_at: null, source_peer: 'coordinator'})),
        calls: [],
        dispatchesIn: rTasks.length,
        callbacksOut: rSum.accepted,
      };
    });
    return {
      key: m.id,
      label: `${cluster.name} · ${m.name}`,
      shortLabel: cluster.name,
      name: cluster.name,
      host: m.name,
      os: `${m.os} · ${roles.length} 角色`,
      protocol: cluster.runtime,
      runId: cluster.run_id,
      health: 'demo',
      sourceTime: s.time || '14:30',
      collectTime: s.time || '14:30',
      link: null,
      stages,
      currentStage: stages.find(x => x.uiStatus === 'active' || x.uiStatus === 'repair')?.id || stages[0]?.id || '—',
      acceptedStages: stages.filter(x => x.uiStatus === 'passed').length,
      totalStages: stages.length,
      tasksDone: sc.accepted,
      tasksTotal: sc.tasks,
      tps: idx === 0 ? 51.6 : idx === 1 ? 44.2 : 36.8,
      cost: sc.cost,
      costPartial: sc.unknownCost > 0,
      coverage: `${sc.priced}/${sc.calls} 调用`,
      codexWeekly: {used_percent: idx === 0 ? 14 : idx === 1 ? 57 : 3, remaining_percent: idx === 0 ? 86 : idx === 1 ? 43 : 97, window_minutes: 10080, plan_type: 'prolite'},
      alerts: buildAlertItems(m.id, stages, roles, 'demo', null).length,
      alertItems: buildAlertItems(m.id, stages, roles, 'demo', null),
      roles,
      calls: [],
      demoSeries: mSeries,
      pricing: null,
      nowMs: Date.now(),
    };
  });
}

function getMachines() {
  return cachedMachines || (cachedMachines = liveMode ? buildLiveMachines() : buildDemoMachines());
}

function ensureSelection(machines) {
  if (!machines.length) return;
  if (!ui.dockMachine || (ui.dockMachine !== 'all' && !machines.some(m => m.key === ui.dockMachine))) {
    ui.dockMachine = machines.length > 1 ? 'all' : machines[0].key;
  }
  if (ui.scope !== 'all' && !machines.some(m => m.key === ui.scope)) {
    ui.scope = 'all';
  }
  if (ui.selectedType && ui.selectedId) {
    const valid = ui.selectedType === 'cluster'
      ? machines.some(m => m.key === ui.selectedId)
      : ui.selectedType === 'agent'
        ? machines.some(m => m.roles.some(r => r.id === ui.selectedId))
        : ui.selectedType === 'stage'
          ? (() => { const [mk, sid] = String(ui.selectedId).split(':'); return machines.some(m => m.key === mk && m.stages.some(s => s.id === sid)); })()
          : ui.selectedType === 'edge'
            ? (() => { const [mk, rel] = String(ui.selectedId).split(':'); const [, to] = (rel || '').split('->'); return machines.some(m => m.key === mk && m.roles.some(r => r.peer === to)); })()
            : false;
    if (!valid) { ui.selectedType = null; ui.selectedId = null; }
  }
}

function focusedMachineKey(machines) {
  if (ui.scope !== 'all') return ui.scope;
  if (ui.dockMachine && ui.dockMachine !== 'all' && machines.some(m => m.key === ui.dockMachine)) return ui.dockMachine;
  return null;
}

function activeFocusKey(machines) {
  return focusedMachineKey(machines) || machines[0]?.key || null;
}

/* ================= TOPBAR & STAGE RAIL ================= */
function connectionBadge(m) {
  return m.connection ? `<span class="connection-badge ${h(m.connection.status)}" data-connection="${h(m.key)}" title="${h(m.connection.detail)}">${h(m.connection.label)}</span>` : '';
}

function groupActivity(m, g) {
  const current = g.id === m.activeGroupId || g.status === 'active';
  const active = current && !m.connection?.historical && !m.stopped;
  return {active, label: m.stopped ? '历史' : current && m.connection?.historical ? '状态未确认' : active ? '活跃' : '已归档'};
}

function renderConnections(machines) {
  const affected = machines.filter(m => m.connection?.attention);
  const alerts = $('#connection-alerts');
  alerts.hidden = affected.length === 0;
  alerts.innerHTML = affected.map(m => `<button type="button" data-open-alert="${h(m.key)}"><strong>${h(m.shortLabel)} · ${h(m.connection.label)}</strong><span>${h(m.connection.detail)}</span></button>`).join('');
  const pill = $('#live-pill');
  const worst = affected.some(m => ['failed', 'unavailable'].includes(m.health)) ? 'unavailable'
    : affected.length ? 'stale' : machines.every(m => m.stopped) ? 'paused'
    : machines.some(m => m.health === 'loading') ? 'paused' : liveMode ? 'live' : 'demo';
  pill.className = `live-pill ${worst}`;
  pill.title = machines.map(m => `${m.name} (${m.host}): ${m.connection?.label || m.health} · ${m.connection?.detail || ''}`).join('\n');
  $('#live-clock').textContent = !liveMode ? 'DEMO' : affected.length ? `${affected.length} 个来源异常`
    : machines.every(m => m.stopped) ? '已停止' : machines.some(m => m.health === 'loading') ? '连接中'
    : machines[0]?.sourceTime || 'LIVE';
  for (const m of machines) {
    $$(`[data-connection="${m.key}"]`).forEach(el => { el.title = m.connection.detail; });
  }
}

function renderTopbar(machines) {
  const scopeGroup = $('#scope-group');
  const multi = machines.length > 1;
  scopeGroup.innerHTML = (multi ? `<button class="seg-btn ${ui.scope === 'all' ? 'active' : ''}" type="button" data-scope="all">全部 (${machines.length})</button>` : '') +
    machines.map(m => {
      const tip = m.alertItems?.length ? `告警：${m.alertItems.map(a => a.title).join('；')}` : `${m.name} (${m.host})`;
      return `<button class="seg-btn ${ui.scope === m.key ? 'active' : ''}" type="button" data-scope="${h(m.key)}" title="${h(tip)}">
        <span class="seg-dot ${m.alerts ? 'warn' : m.health === 'stale' ? 'stale' : ''}"></span>${h(m.label)}
      </button>`;
    }).join('');

  const kpi = $('#global-kpi');
  if (ui.scope === 'all' && multi) {
    const done = machines.reduce((n, m) => n + (m.totalTasksDone ?? m.tasksDone), 0);
    const total = machines.reduce((n, m) => n + (m.totalTasksTotal ?? m.tasksTotal), 0);
    const knownCost = machines.filter(m => Number.isFinite(m.totalCost ?? m.cost));
    const totalCost = knownCost.reduce((n, m) => n + (m.totalCost ?? m.cost), 0);
    const primaryTps = machines.map(m => m.totalTps ?? m.tps).find(Number.isFinite) ?? null;
    const focusStages = machines.map(m => `<span class="kpi-val ${m.alerts ? 'danger' : 'accent'}">${h(m.currentStage)}</span>`).join('<span style="color:var(--text-dim)">/</span>');
    kpi.innerHTML = `
      <div class="kpi-item"><span class="kpi-label">焦点</span>${focusStages}</div>
      <div class="kpi-item hide-md"><span class="kpi-label">任务</span><span class="kpi-val">${done}/${total}</span></div>
      <div class="kpi-item"><span class="kpi-label">TPS</span><span class="kpi-val">${primaryTps !== null ? primaryTps.toFixed(1) : '未知'}</span></div>
      <div class="kpi-item"><span class="kpi-label">Cost</span><span class="kpi-val">${knownCost.length ? fmtUsd(totalCost) : '未知'}</span></div>
    `;
  } else {
    const m = machines.find(x => x.key === ui.scope) || machines[0];
    if (!m) { kpi.innerHTML = ''; return; }
    const grpSuffix = m.selectedGroupId && m.selectedGroupId !== 'all' ? ` (${m.selectedGroupId})` : '';
    kpi.innerHTML = `
      <div class="kpi-item"><span class="kpi-label">阶段</span><span class="kpi-val ${m.alerts ? 'danger' : 'accent'}">${h(m.currentStage)}</span></div>
      <div class="kpi-item"><span class="kpi-label">验收</span><span class="kpi-val">${m.acceptedStages}/${m.totalStages}</span></div>
      <div class="kpi-item hide-md"><span class="kpi-label">任务</span><span class="kpi-val">${m.tasksDone}/${m.tasksTotal}</span></div>
      <div class="kpi-item"><span class="kpi-label">TPS</span><span class="kpi-val">${m.tps !== null ? m.tps.toFixed(1) : '未知'}</span></div>
      <div class="kpi-item" title="${h(m.costTitle || '')}"><span class="kpi-label">Cost${h(grpSuffix)}</span><span class="kpi-val">${fmtUsd(m.cost)}</span></div>
    `;
  }

  renderConnections(machines);
}

function renderStageRail(machines) {
  const railEl = $('#stage-rail');
  railEl.querySelectorAll('.stage-rail-row[data-rail-machine]').forEach(row => {
    const tr = row.querySelector('.rail-track');
    if (tr) ui.railScroll[row.dataset.railMachine] = tr.scrollLeft;
  });
  const focusKey = focusedMachineKey(machines);
  const multi = machines.length > 1;
  railEl.innerHTML = machines.map(m => {
    const isFocused = multi && focusKey === m.key;
    const isUnfocused = multi && focusKey !== null && focusKey !== m.key;
    const dotCls = m.alerts ? 'warn' : m.health === 'stale' ? 'stale' : '';
    const trackHtml = m.stages.length ? m.stages.map((st, idx) => {
      const key = `${m.key}:${st.id}`;
      const sel = ui.selectedType === 'stage' && ui.selectedId === key;
      const prevDone = idx > 0 && m.stages[idx - 1].uiStatus === 'passed';
      const conn = idx > 0 ? `<span class="stage-connector ${prevDone ? (st.uiStatus === 'active' ? 'active' : 'done') : ''}"></span>` : '';
      const icon = st.uiStatus === 'passed' ? '<span class="st-check">✓</span>'
        : (st.uiStatus === 'active' || st.uiStatus === 'repair' ? '<span class="st-dot"></span>' : '');
      return `${conn}<button class="stage-pill ${st.uiStatus} ${sel ? 'selected' : ''}" type="button" data-stage="${h(key)}" title="${h(m.shortLabel + ' · ' + st.id + ' ' + st.name + ' · ' + gateZh(st.status))}">
        ${icon}<span class="st-id">${h(st.id)}</span><span class="st-name">${h(st.name)}</span>
      </button>`;
    }).join('') : `<span style="font-family:var(--font-mono);font-size:10.5px;color:var(--text-dim)">${h(m.os)}</span>`;
    const alertTip = m.alertItems?.length ? ' · 告警：' + m.alertItems.map(a => a.title).join('；') : '';
    const title = (isFocused ? `点击取消聚焦 ${m.host}` : `点击聚焦 ${m.host}`) + alertTip;
    return `<div class="stage-rail-row ${isFocused ? 'focused' : ''} ${isUnfocused ? 'unfocused' : ''}" data-rail-machine="${h(m.key)}" data-historical="${Boolean(m.connection?.historical)}" title="${h(title)}">
      <button class="rail-meta" type="button" data-rail-machine="${h(m.key)}" title="${h(title)}">
        <span class="rail-meta-left"><span class="rail-dot ${dotCls}"></span><span class="rail-cluster-name">${h(m.label)}</span></span>
        <span class="rail-progress">${m.acceptedStages}/${m.totalStages}</span>
      </button>
      <div class="rail-track">${trackHtml}</div>
    </div>`;
  }).join('');
  railEl.querySelectorAll('.stage-rail-row[data-rail-machine]').forEach(row => {
    const tr = row.querySelector('.rail-track');
    const saved = ui.railScroll[row.dataset.railMachine];
    if (tr && saved) tr.scrollLeft = saved;
  });
}

/* ================= TOPOLOGY LAYOUT & RENDER ================= */
function sparkSvg(values, status) {
  if (!values || !values.length) {
    return `<svg class="spark-svg" viewBox="0 0 54 16"><line x1="2" y1="8" x2="52" y2="8" stroke="rgba(255,255,255,0.1)" stroke-dasharray="2 3" stroke-width="1.1"/></svg>`;
  }
  const stroke = status === 'running' ? '#38bdf8' : status === 'completed' ? 'rgba(52, 211, 153, 0.72)' : 'rgba(203, 213, 225, 0.42)';
  const min = Math.min(...values) * 0.92, max = Math.max(...values) * 1.04;
  const pts = values.map((v, i) => [
    ((i / Math.max(1, values.length - 1)) * 50 + 2).toFixed(1),
    (14 - ((v - min) / (max - min || 1)) * 11).toFixed(1),
  ]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ',' + p[1]).join(' ');
  const last = pts.at(-1);
  return `<svg class="spark-svg" viewBox="0 0 54 16"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.1" fill="${stroke}"/></svg>`;
}

function resolveOss4NodeLive(r) {
  const dp = r?.machineKey === 'oss4' ? oss4Dream?.peers?.[r.peer] : null;
  if (!dp) {
    return {
      state: r.state,
      stateLabel: statusZh(r.state),
      stage: r.stage,
      phase: '',
      caption: r.liveTask,
      pills: [],
    };
  }
  const dreamSt = {
    thinking: ['思考中', 'running'],
    running_tool: ['执行中', 'running'],
    verifying: ['基线校验', 'running'],
    blind_trial: ['盲测中', 'running'],
    governor_takeover: ['管家接管', 'running'],
    completed: ['已完成', 'completed'],
    failed: ['失败', 'failed'],
    idle: ['待命', 'idle'],
  };
  let [stateLabel, state] = dreamSt[dp.status] || [statusZh(r.state), r.state];
  const base = dp.baselines || {};
  const sc = dp.scores || {};
  const stratActive = ['thinking', 'running_tool'].includes(oss4Dream?.peers?.['worker-05']?.status);
  if (r.peer !== 'governor' && r.peer !== 'worker-05' && !['thinking', 'running_tool', 'verifying', 'blind_trial', 'governor_takeover', 'completed', 'failed'].includes(dp.status) && Number.isFinite(sc.sol_latest) && sc.sol_latest >= 0.45 && stratActive) {
    stateLabel = '待策略调向';
    state = 'waiting';
  }
  const pills = [];
  if (Number.isFinite(base.oracle)) {
    pills.push({text: `Oracle ${base.oracle.toFixed(1)}`, cls: base.oracle >= 0.99 ? 'good' : 'bad'});
  }
  if (Number.isFinite(base.nop) && base.nop > 0.01) {
    pills.push({text: `NOP ${base.nop.toFixed(1)}`, cls: 'bad'});
  }
  if (Number.isFinite(sc.sol_latest)) {
    pills.push({text: `Sol ${sc.sol_latest.toFixed(2)}`, cls: sc.sol_latest < 0.45 ? 'good' : 'warn'});
  }
  if (Number.isFinite(sc.astra_final)) {
    pills.push({text: `Astra ${sc.astra_final.toFixed(2)}`, cls: sc.astra_final < 0.45 ? 'good' : 'warn'});
  }
  if (state === 'running' && Number.isFinite(dp.step_count) && dp.step_count > 0) {
    pills.push({text: `步 ${dp.step_count}`, cls: ''});
  }
  if (Number.isFinite(dp.recovery_round) && dp.recovery_round > 0) {
    pills.push({text: `接管×${dp.recovery_round}`, cls: 'warn'});
  }
  const thoughtFirstLine = dp.latest_thought ? String(dp.latest_thought).split('\n')[0].trim() : '';
  const caption = dp.current_action || thoughtFirstLine || r.liveTask;
  return {
    state,
    stateLabel,
    stage: dp.stage || r.stage,
    phase: dp.phase || '',
    caption,
    pills,
  };
}

function computeTopology(machines) {
  const shown = ui.scope === 'all' ? machines : machines.filter(m => m.key === ui.scope);
  const clusters = [], nodes = [], edges = [];
  const singleMode = shown.length === 1;

  if (!singleMode) {
    const cw = 556, gap = 28;
    let maxH = 520;
    shown.forEach((m, ci) => {
      const ox = ci * (cw + gap), oy = 0;
      const gov = m.roles.find(r => r.peer === 'governor' || r.kind === 'lead') || m.roles[0];
      const workers = m.roles.filter(r => r !== gov);
      const rows = Math.max(1, Math.ceil(workers.length / 2));
      const gh = 124, wh = 136, ww = 242, wGapX = 20, wGapY = 38;
      const groupBarH = m.groups?.length > 1 ? 36 : 0;
      const startY = 72 + groupBarH + gh + (workers.length ? 52 : 0);
      const ch = Math.max(260, startY + rows * wh + Math.max(0, rows - 1) * wGapY + 26);
      maxH = Math.max(maxH, ch);
      clusters.push({machine: m, x: ox, y: oy, w: cw, h: ch});

      if (gov) {
        const gx = ox + 26, gy = oy + 72 + groupBarH, gw = cw - 52;
        nodes.push({role: gov, machine: m, x: gx, y: gy, w: gw, h: gh, isGov: true});
        workers.forEach((wRole, wi) => {
          const col = wi % 2, row = Math.floor(wi / 2);
          const wx = ox + 26 + col * (ww + wGapX);
          const wy = startY + row * (wh + wGapY);
          nodes.push({role: wRole, machine: m, x: wx, y: wy, w: ww, h: wh, isGov: false});

          const srcX = gx + gw * (0.2 + (wi / Math.max(1, workers.length - 1)) * 0.6);
          const srcY = gy + gh;
          const dstX = wx + (col === 0 ? ww * 0.44 : ww * 0.56);
          const dstY = wy;
          let dDispatch, dCallback, bx, by;
          if (row === 0) {
            const midY = srcY + 26;
            dDispatch = `M ${srcX} ${srcY} C ${srcX} ${midY}, ${dstX} ${midY}, ${dstX} ${dstY}`;
            dCallback = `M ${dstX + 10} ${dstY} C ${dstX + 10} ${midY - 4}, ${srcX + 10} ${midY - 4}, ${srcX + 10} ${srcY}`;
            bx = (srcX + dstX) / 2;
            by = midY;
          } else {
            const railX = col === 0 ? ox + 11 : ox + cw - 11;
            const entryX = col === 0 ? wx : wx + ww, entryY = wy + wh * 0.42;
            const govOutX = col === 0 ? gx : gx + gw, govOutY = gy + gh * 0.65;
            dDispatch = `M ${govOutX} ${govOutY} C ${railX} ${govOutY}, ${railX} ${entryY}, ${entryX} ${entryY}`;
            dCallback = `M ${entryX} ${entryY + 10} C ${railX} ${entryY + 10}, ${railX} ${govOutY + 10}, ${govOutX} ${govOutY + 10}`;
            bx = col === 0 ? wx + 46 : wx + ww - 46;
            by = wy - wGapY / 2;
          }
          const liveSt = resolveOss4NodeLive(wRole).state;
          edges.push({
            id: `${m.key}:${gov.peer}->${wRole.peer}`, machineKey: m.key, from: gov.id, to: wRole.id,
            active: liveSt === 'running', dDispatch, dCallback, bx, by,
            dispatches: wRole.dispatchesIn, callbacks: wRole.callbacksOut,
          });
        });
      }
    });
    ui.bounds = {width: Math.max(cw, shown.length * cw + Math.max(0, shown.length - 1) * gap), height: maxH};
  } else {
    const m = shown[0];
    const gov = m.roles.find(r => r.peer === 'governor' || r.kind === 'lead') || m.roles[0];
    const workers = m.roles.filter(r => r !== gov);
    const groupBarH = m.groups?.length > 1 ? 36 : 0;
    const wh = 136, startY = 78 + groupBarH;
    const useTwoCols = workers.length >= 4;

    if (useTwoCols) {
      const cols = 2, rows = Math.ceil(workers.length / cols);
      const ww = 340, colGap = 24, rowGap = 18;
      const gx = 24, gw = 280, gh = 166;
      const wx0 = gx + gw + 80;
      const cw = wx0 + cols * ww + (cols - 1) * colGap + 28;
      const ch = Math.max(380, startY + rows * wh + (rows - 1) * rowGap + 24);
      clusters.push({machine: m, x: 0, y: 0, w: cw, h: ch});
      if (gov) {
        const gy = Math.max(startY, Math.round((ch - gh) / 2) + 8);
        nodes.push({role: gov, machine: m, x: gx, y: gy, w: gw, h: gh, isGov: true});
        workers.forEach((wRole, wi) => {
          const col = wi % 2, row = Math.floor(wi / 2);
          const wx = wx0 + col * (ww + colGap);
          const wy = startY + row * (wh + rowGap);
          nodes.push({role: wRole, machine: m, x: wx, y: wy, w: ww, h: wh, isGov: false});
          const liveSt = resolveOss4NodeLive(wRole).state;
          if (col === 0) {
            const srcX = gx + gw, srcY = gy + 24 + (wi / Math.max(1, workers.length - 1)) * (gh - 48);
            const dstX = wx, dstY = wy + wh * 0.44;
            const c1x = srcX + 38, c2x = dstX - 38;
            edges.push({
              id: `${m.key}:${gov.peer}->${wRole.peer}`, machineKey: m.key, from: gov.id, to: wRole.id,
              active: liveSt === 'running',
              dDispatch: `M ${srcX} ${srcY} C ${c1x} ${srcY}, ${c2x} ${dstY}, ${dstX} ${dstY}`,
              dCallback: `M ${dstX} ${dstY + 12} C ${c2x} ${dstY + 12}, ${c1x} ${srcY + 12}, ${srcX} ${srcY + 12}`,
              bx: (srcX + dstX) / 2, by: (srcY + dstY) / 2 - 2,
              dispatches: wRole.dispatchesIn, callbacks: wRole.callbacksOut,
            });
          } else {
            const srcX = gx + gw * 0.65, srcY = row === 0 ? gy : gy + gh;
            const dstX = wx + ww * 0.5, dstY = row === 0 ? wy : wy + wh;
            const laneY = row === 0 ? Math.min(srcY, dstY) - 14 : Math.max(srcY, dstY) + 14;
            edges.push({
              id: `${m.key}:${gov.peer}->${wRole.peer}`, machineKey: m.key, from: gov.id, to: wRole.id,
              active: liveSt === 'running',
              dDispatch: `M ${srcX} ${srcY} C ${srcX} ${laneY}, ${dstX} ${laneY}, ${dstX} ${dstY}`,
              dCallback: `M ${dstX + 10} ${dstY} C ${dstX + 10} ${laneY + (row === 0 ? -4 : 4)}, ${srcX + 10} ${laneY + (row === 0 ? -4 : 4)}, ${srcX + 10} ${srcY}`,
              bx: (srcX + dstX) / 2, by: laneY,
              dispatches: wRole.dispatchesIn, callbacks: wRole.callbacksOut,
            });
          }
        });
      }
      ui.bounds = {width: cw, height: ch};
    } else {
      const wGap = 14, cw = 920;
      const ch = Math.max(360, startY + Math.max(1, workers.length) * wh + Math.max(0, workers.length - 1) * wGap + 28);
      clusters.push({machine: m, x: 0, y: 0, w: cw, h: ch});
      if (gov) {
        const gx = 24, gw = 310, gh = 166;
        const gy = Math.max(startY, Math.round((ch - gh) / 2) + 20);
        nodes.push({role: gov, machine: m, x: gx, y: gy, w: gw, h: gh, isGov: true});
        const wx = 506, ww = 390;
        workers.forEach((wRole, wi) => {
          const wy = startY + wi * (wh + wGap);
          nodes.push({role: wRole, machine: m, x: wx, y: wy, w: ww, h: wh, isGov: false});
          const srcX = gx + gw;
          const srcY = gy + 28 + (wi / Math.max(1, workers.length - 1)) * (gh - 56);
          const dstX = wx, dstY = wy + wh * 0.44;
          const c1x = srcX + 74, c2x = dstX - 74;
          const liveSt = resolveOss4NodeLive(wRole).state;
          edges.push({
            id: `${m.key}:${gov.peer}->${wRole.peer}`, machineKey: m.key, from: gov.id, to: wRole.id,
            active: liveSt === 'running',
            dDispatch: `M ${srcX} ${srcY} C ${c1x} ${srcY}, ${c2x} ${dstY}, ${dstX} ${dstY}`,
            dCallback: `M ${dstX} ${dstY + 12} C ${c2x} ${dstY + 12}, ${c1x} ${srcY + 12}, ${srcX} ${srcY + 12}`,
            bx: (srcX + dstX) / 2, by: (srcY + dstY) / 2 - 2,
            dispatches: wRole.dispatchesIn, callbacks: wRole.callbacksOut,
          });
        });
      }
      ui.bounds = {width: cw, height: ch};
    }
  }
  return {clusters, nodes, edges};
}

let topoCache = {adj: new Map(), nodes: [], edgeEls: []};
let hoverTimer = null;

function syncGroupBarOverflow(wrap) {
  const bar = wrap?.querySelector('.cluster-group-bar');
  const prev = wrap?.querySelector('.group-scroll-btn.prev');
  const next = wrap?.querySelector('.group-scroll-btn.next');
  if (!bar || !prev || !next) return;
  const maxScroll = Math.max(0, bar.scrollWidth - bar.clientWidth);
  prev.hidden = maxScroll <= 2 || bar.scrollLeft <= 2;
  next.hidden = maxScroll <= 2 || bar.scrollLeft >= maxScroll - 2;
}

function syncAllGroupBars() {
  const layer = $('#clusters-layer');
  if (!layer) return;
  layer.querySelectorAll('.cluster-group-bar-wrap').forEach(wrap => {
    const bar = wrap.querySelector('.cluster-group-bar');
    const key = bar?.dataset.groupBar;
    if (bar && key && Number.isFinite(ui.groupBarScroll[key])) {
      bar.scrollLeft = ui.groupBarScroll[key];
    }
    syncGroupBarOverflow(wrap);
  });
}

function applyHoverClasses() {
  const hoverId = ui.hoverAgentId;
  const neighbors = hoverId ? topoCache.adj.get(hoverId) : null;
  for (const item of topoCache.nodes) {
    const dimmed = Boolean(hoverId && item.id !== hoverId && !(neighbors && neighbors.has(item.id)));
    item.el.classList.toggle('dimmed', dimmed);
  }
  for (const item of topoCache.edgeEls) {
    const related = !hoverId || item.from === hoverId || item.to === hoverId;
    const dim = Boolean(hoverId && !related);
    const hi = Boolean((hoverId && related) || item.isSel);
    if (!item.isPulse) item.el.classList.toggle('highlighted', hi);
    item.el.classList.toggle(item.isBadge ? 'dimmed' : 'edge-dimmed', dim);
  }
}

function setHoverAgent(next, immediate = false) {
  clearTimeout(hoverTimer);
  hoverTimer = null;
  if (!next) {
    if (ui.hoverAgentId !== null) {
      ui.hoverAgentId = null;
      applyHoverClasses();
    }
    return;
  }
  if (ui.activePointer || dragOrigin || dockDrag || groupBarDrag) return;
  if (next === ui.hoverAgentId) return;
  if (immediate || ui.hoverAgentId !== null) {
    ui.hoverAgentId = next;
    applyHoverClasses();
    return;
  }
  hoverTimer = setTimeout(() => {
    hoverTimer = null;
    if (ui.activePointer || dragOrigin || dockDrag || groupBarDrag) return;
    if (ui.hoverAgentId !== next) {
      ui.hoverAgentId = next;
      applyHoverClasses();
    }
  }, 65);
}

function renderTopologyEdges(edges) {
  const svg = $('#edges-svg');
  svg.setAttribute('width', ui.bounds.width + 60);
  svg.setAttribute('height', ui.bounds.height + 60);
  let svgHtml = '', badgesHtml = '';

  edges.forEach(e => {
    const isSel = ui.selectedType === 'edge' && ui.selectedId === e.id;
    const selCls = isSel ? 'selected' : '';
    const hi = isSel ? 'highlighted' : '';
    const attrs = `data-from="${h(e.from)}" data-to="${h(e.to)}" data-edge-id="${h(e.id)}"`;
    if (ui.layers.dispatch) {
      svgHtml += `<path class="edge-path edge-dispatch ${e.active ? 'active' : ''} ${hi} ${selCls}" ${attrs} d="${e.dDispatch}"/>`;
      if (e.active) svgHtml += `<path class="edge-pulse" data-pulse="1" ${attrs} d="${e.dDispatch}"/>`;
      svgHtml += `<path class="edge-hit" data-edge="${h(e.id)}" d="${e.dDispatch}"/>`;
    }
    if (ui.layers.callback) {
      svgHtml += `<path class="edge-path edge-callback ${hi} ${selCls}" ${attrs} d="${e.dCallback}"/>`;
      svgHtml += `<path class="edge-hit" data-edge="${h(e.id)}" d="${e.dCallback}"/>`;
    }
    if ((ui.layers.dispatch || ui.layers.callback) && (e.dispatches || e.callbacks)) {
      badgesHtml += `<button class="edge-badge ${hi} ${selCls}" type="button" data-edge="${h(e.id)}" ${attrs} style="left:${e.bx}px;top:${e.by}px" title="${isSel ? '再次点击取消选中连线' : '派单 ' + e.dispatches + ' · 回调 ' + e.callbacks}">${e.dispatches} / ${e.callbacks}</button>`;
    }
  });
  svg.innerHTML = svgHtml;
  const badgesLayer = $('#edge-badges-layer');
  badgesLayer.innerHTML = badgesHtml;

  topoCache.edgeEls = [
    ...[...svg.querySelectorAll('.edge-path, .edge-pulse')].map(el => ({
      el,
      from: el.dataset.from,
      to: el.dataset.to,
      isSel: el.classList.contains('selected'),
      isPulse: el.dataset.pulse === '1',
      isBadge: false,
    })),
    ...[...badgesLayer.querySelectorAll('.edge-badge')].map(el => ({
      el,
      from: el.dataset.from,
      to: el.dataset.to,
      isSel: el.classList.contains('selected'),
      isPulse: false,
      isBadge: true,
    })),
  ];
  applyHoverClasses();
}

function updateQuotaRingButtons() {
  const layer = $('#clusters-layer');
  if (!layer) return;
  layer.querySelectorAll('[data-quota-ring]').forEach(btn => {
    btn.classList.toggle('open', btn.dataset.quotaRing === ui.openQuotaKey);
  });
}

function renderTopology(machines) {
  const empty = $('#runtime-empty');
  const hasAnyRoles = machines.some(m => m.roles.length > 0);
  empty.hidden = hasAnyRoles;
  if (!hasAnyRoles) {
    $('#clusters-layer').innerHTML = '';
    $('#edges-svg').innerHTML = '';
    $('#edge-badges-layer').innerHTML = '';
    $('#nodes-layer').innerHTML = '';
    topoCache = {adj: new Map(), nodes: [], edgeEls: []};
    ui.hoverAgentId = null;
    return;
  }

  const {clusters, nodes, edges} = computeTopology(machines);
  const multi = ui.scope === 'all' && machines.length > 1;
  const focusKey = focusedMachineKey(machines);

  $('#clusters-layer').innerHTML = clusters.map(cl => {
    const m = cl.machine;
    const isFocused = multi && focusKey === m.key;
    const isUnfocused = multi && focusKey !== null && focusKey !== m.key;
    const hdrTitle = isFocused
      ? `点击取消聚焦 ${m.host} · 双击放大单机视图`
      : `点击聚焦 ${m.host}（同步遥测、阶段与检查器） · 双击放大单机视图`;
    const groupBarHtml = m.groups?.length > 1 ? `<div class="cluster-group-bar-wrap" data-group-wrap="${h(m.key)}">
      <button class="group-scroll-btn prev" type="button" data-group-scroll="${h(m.key)}:-1" aria-label="向左滚动工作组" title="向左滚动" hidden>‹</button>
      <div class="cluster-group-bar" data-group-bar="${h(m.key)}">
        <button class="group-pill ${m.selectedGroupId === 'all' ? 'active' : ''}" type="button" data-group-filter="${h(m.key)}:all" title="显示整机全部 A2A 组的汇总任务与消耗（合计 ${fmtUsd(m.totalCost)}）">
          <span>全部组 (${m.groups.length})</span><span class="gp-cost">${fmtUsd(m.totalCost)}</span>
        </button>
        ${m.groups.map(g => {
          const {active: isActive, label: activityLabel} = groupActivity(m, g);
          const sel = m.selectedGroupId === g.id;
          return `<button class="group-pill ${sel ? 'active' : ''} ${isActive ? 'is-live' : 'is-archived'}" type="button" data-group-filter="${h(m.key)}:${h(g.id)}" title="${h(g.name)} · 阶段 ${h(g.stages.join(','))} · ${activityLabel} · 任务 ${g.tasksDone}/${g.tasksTotal} · ${fmtUsd(g.cost)}">
            ${isActive ? '<span class="gp-dot"></span>' : ''}<span>${h(g.id)}</span><span class="gp-stage">${h(g.stages.join('/'))}</span><span class="gp-cost">${fmtUsd(g.cost)}</span>
          </button>`;
        }).join('')}
      </div>
      <button class="group-scroll-btn next" type="button" data-group-scroll="${h(m.key)}:1" aria-label="向右滚动工作组" title="向右滚动" hidden>›</button>
    </div>` : '';
    const subGroupNote = m.selectedGroupId && m.selectedGroupId !== 'all' ? ` · 组 ${m.selectedGroupId}（整机 ${fmtUsd(m.totalCost)}）` : (m.activeGroupId ? ` · ${m.connection?.historical ? '上次活跃组' : '活跃组'} ${m.activeGroupId}` : '');
    return `<div class="cluster-frame ${isFocused ? 'focused' : ''} ${isUnfocused ? 'unfocused' : ''}" data-cluster-frame="${h(m.key)}" style="left:${cl.x}px;top:${cl.y}px;width:${cl.w}px;height:${cl.h}px">
      <div class="cluster-header" data-focus-cluster="${h(m.key)}" title="${h(hdrTitle)}">
        <div class="cluster-id-block">
          <div class="cluster-titles">
            <div class="cluster-top-row">
              <span class="cluster-name">${h(m.name)}</span>
              <span class="proto-badge">${h(m.protocol)}</span>
              ${connectionBadge(m)}
              ${isFocused ? '<span class="focus-pill"><span class="fdot"></span>当前焦点</span>' : ''}
              ${m.alerts ? `<button class="alert-chip" type="button" data-open-alert="${h(m.key)}" title="${h(m.alertItems.map(a => a.title + ' — ' + a.detail).join('\n') + '\n点击查看告警详情')}">▲ ${m.alerts}</button>` : ''}
            </div>
            <div class="cluster-sub">${h(m.host)} · ${h(m.os)} · ${h(m.sourceTime)}${h(subGroupNote)}</div>
          </div>
        </div>
        <div class="cluster-stats">
          <div class="cluster-stat"><div class="val">${m.tasksDone}/${m.tasksTotal}</div><div class="lbl">TASKS</div></div>
          <div class="cluster-stat"><div class="val">${m.tps !== null ? m.tps.toFixed(1) : '—'}</div><div class="lbl">TPS</div></div>
          <div class="cluster-stat" title="${h(m.costTitle || '')}"><div class="val">${fmtUsd(m.cost)}</div><div class="lbl">COST</div></div>
          <button class="quota-ring-btn ${ui.openQuotaKey === m.key ? 'open' : ''}" type="button" data-quota-ring="${h(m.key)}" title="Codex Weekly 余额 · 点击展开详情" aria-label="${h(m.name)} Codex Weekly 余额 ${h(quotaPctText(m.codexWeekly))}">${quotaRingSvg(m.codexWeekly, 34)}</button>
        </div>
      </div>
      ${groupBarHtml}
    </div>`;
  }).join('');
  syncAllGroupBars();

  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, new Set());
    if (!adj.has(e.to)) adj.set(e.to, new Set());
    adj.get(e.from).add(e.to);
    adj.get(e.to).add(e.from);
  }
  topoCache.adj = adj;

  const nodesLayer = $('#nodes-layer');
  nodesLayer.innerHTML = nodes.map(n => {
    const r = n.role;
    const isSel = ui.selectedType === 'agent' && ui.selectedId === r.id;
    const live = resolveOss4NodeLive(r);
    const stageObj = n.machine.stages.find(s => s.id === live.stage || s.id === r.stage);
    const warnStage = stageObj?.uiStatus === 'repair';
    const scoreHtml = live.pills.length
      ? `<div class="node-score-row">${live.pills.map(p => `<span class="node-score-pill ${h(p.cls)}">${h(p.text)}</span>`).join('')}</div>`
      : '';

    return `<article class="agent-node ${n.isGov ? 'is-governor' : ''} ${isSel ? 'selected' : ''}"
      data-agent="${h(r.id)}" data-status="${h(live.state)}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px">
      <div class="node-head">
        <div class="node-ident">
          <div class="role-avatar">${h(r.glyph)}</div>
          <div class="node-name-wrap">
            <div class="node-name">${h(r.name)}</div>
            <div class="node-role-sub">${h(r.roleLabel)}</div>
          </div>
        </div>
        <span class="status-label ${h(live.state)}"><span class="dot"></span>${h(live.stateLabel)}</span>
      </div>
      <div class="node-task-line" title="${h(live.caption)}">
        <span class="task-stage-tag ${warnStage ? 'warn' : ''}">${h(live.stage)}</span>
        ${live.phase ? `<span class="node-phase-tag">${h(live.phase)}</span>` : ''}
        <span class="task-caption">${h(live.caption)}</span>
      </div>
      ${scoreHtml}
      <div class="node-metrics">
        <div style="display:flex;align-items:center;gap:12px">
          <div class="metric-pair" title="${h(r.rateTitle || '')}"><span class="k">TPS</span><span class="v ${r.tps === null ? 'unknown' : ''}">${r.tps !== null ? r.tps.toFixed(1) : '—'}</span></div>
          <div class="metric-pair" title="${h(r.costTitle || '')}"><span class="k">COST</span><span class="v ${r.cost === null ? 'unknown' : ''}">${r.cost !== null ? fmtUsd(r.cost) : '—'}</span></div>
        </div>
        ${sparkSvg(r.spark, live.state)}
      </div>
    </article>`;
  }).join('');

  topoCache.nodes = [...nodesLayer.querySelectorAll('.agent-node')].map(el => ({el, id: el.dataset.agent}));
  if (ui.hoverAgentId && !topoCache.nodes.some(n => n.id === ui.hoverAgentId)) {
    ui.hoverAgentId = null;
  }
  renderTopologyEdges(edges);
}

function positionQuotaPopover() {
  const pop = $('#quota-popover');
  const area = $('#topology-view');
  if (!pop || pop.hidden || !area || !ui.openQuotaKey) return;
  const btn = area.querySelector(`[data-quota-ring="${ui.openQuotaKey}"]`);
  if (!btn) { pop.hidden = true; return; }
  const aRect = area.getBoundingClientRect();
  const bRect = btn.getBoundingClientRect();
  const pw = pop.offsetWidth || 256;
  const ph = pop.offsetHeight || 180;
  const pad = 12;
  let left = bRect.right - aRect.left - pw;
  left = Math.max(pad, Math.min(aRect.width - pw - pad, left));
  let top = bRect.bottom - aRect.top + 8;
  if (top + ph > aRect.height - pad) {
    top = Math.max(pad, bRect.top - aRect.top - ph - 8);
  }
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function renderQuotaPopover(machines) {
  const pop = $('#quota-popover');
  if (!pop) return;
  if (!ui.openQuotaKey || ui.view !== 'topology') {
    pop.hidden = true;
    return;
  }
  const m = machines.find(x => x.key === ui.openQuotaKey);
  if (!m) {
    ui.openQuotaKey = null;
    pop.hidden = true;
    return;
  }
  const q = m.codexWeekly;
  const tone = quotaTone(q);
  const usedText = q && Number.isFinite(q.used_percent) ? (Number.isInteger(q.used_percent) ? q.used_percent.toFixed(0) : q.used_percent.toFixed(1)) + '%' : '未知';
  const winDays = q && Number.isFinite(q.window_minutes) ? Math.round(q.window_minutes / 1440) + ' 天' : '7 天';
  pop.innerHTML = `
    <div class="qp-head">
      <div class="qp-title-wrap">
        <div class="qp-title">Codex Weekly 余额 ${q?.plan_type ? `<span class="proto-badge">${h(q.plan_type)}</span>` : ''}</div>
        <div class="qp-sub">${h(m.name)} · ${h(m.host)}</div>
      </div>
      <button class="qp-close" type="button" id="close-quota-popover" aria-label="关闭余额详情">✕</button>
    </div>
    ${q ? `<div class="qp-hero">
      ${quotaRingSvg(q, 48, 3.8)}
      <div class="qp-hero-stats">
        <div class="qp-hero-rem quota-pct ${tone}">剩余 ${h(quotaPctText(q))}</div>
        <div class="qp-hero-used">本周已用 ${h(usedText)}</div>
        <div class="qp-bar"><div class="quota-bar-fill ${tone}" style="width:${q.remaining_percent.toFixed(0)}%"></div></div>
      </div>
    </div>
    <div class="qp-rows">
      <div class="qp-row"><span class="k">重置时间</span><span class="v">${q.resets_at ? h(shortDateTime(q.resets_at)) : '未知'}</span></div>
      <div class="qp-row"><span class="k">统计窗口</span><span class="v">${h(winDays)} (${q.window_minutes}m)</span></div>
      <div class="qp-row"><span class="k">最近观测</span><span class="v">${q.observed_at ? h(shortTime(q.observed_at)) : '未知'}</span></div>
    </div>` : `<div style="font-size:11.5px;color:var(--text-muted);padding:6px 0">暂未采集到该机器的 Codex Weekly 余额记录。</div>`}
  `;
  pop.hidden = false;
  positionQuotaPopover();
}

/* ================= STAGE DAG & TRACE WATERFALL ================= */
function renderDagView(machines) {
  const m = machines.find(x => x.key === activeFocusKey(machines)) || machines[0];
  if (!m) return;
  const phases = [...new Set(m.stages.map(s => s.phase || '阶段'))];
  $('#dag-view').innerHTML = `
    <div class="dag-header">
      <div>
        <div class="dag-title">${h(m.name)} · 阶段验收流程 (${h(m.stages[0]?.id || '—')} → ${h(m.stages.at(-1)?.id || '—')})</div>
        <div class="dag-sub">${h(m.host)} · 当前 ${h(m.currentStage)} · 已验收 ${m.acceptedStages}/${m.totalStages}</div>
      </div>
      ${machines.length > 1 ? `<div class="seg-group">${machines.map(x => `<button class="seg-btn ${x.key === m.key ? 'active' : ''}" type="button" data-dag-cluster="${h(x.key)}">${h(x.label)}</button>`).join('')}</div>` : ''}
    </div>
    ${phases.map(ph => {
      const items = m.stages.filter(s => (s.phase || '阶段') === ph);
      return `<div class="phase-swimlane">
        <div class="swimlane-label"><span>${h(ph)}</span><span>${items.filter(s => s.uiStatus === 'passed').length}/${items.length}</span></div>
        <div class="dag-grid">${items.map(st => {
          const key = `${m.key}:${st.id}`;
          const sel = ui.selectedType === 'stage' && ui.selectedId === key;
          const stCls = st.uiStatus === 'passed' ? 'completed' : st.uiStatus === 'active' ? 'running' : st.uiStatus === 'repair' ? 'failed' : 'waiting';
          return `<div class="dag-card ${st.uiStatus} ${sel ? 'selected' : ''}" data-stage="${h(key)}">
            <div class="dag-card-top">
              <span class="dag-id">${h(st.id)}</span>
              <span class="status-label ${stCls}" style="padding:2px 7px;font-size:10.5px"><span class="dot"></span>${h(gateZh(st.status))}</span>
            </div>
            <div class="dag-name">${h(st.name)}</div>
            <div class="dag-crit">${h(st.criterion || '无验收描述')}</div>
            <div class="dag-foot"><span>${st.depends?.length ? '← ' + h(st.depends.join(',')) : 'ROOT'}</span><span>证据 ${st.evidence?.length || 0} · 任务 ${st.tasks?.length || 0}</span></div>
          </div>`;
        }).join('')}</div>
      </div>`;
    }).join('')}
  `;
}

function renderTracesView(machines) {
  const m = machines.find(x => x.key === activeFocusKey(machines)) || machines[0];
  if (!m) return;
  const timed = m.calls.filter(c => {
    const endIso = c.finished_at || c.observed_at;
    return c.started_at && endIso && Date.parse(endIso) > Date.parse(c.started_at);
  }).slice(-14).reverse();

  let bodyHtml = '';
  if (!timed.length) {
    bodyHtml = `<div style="padding:28px;text-align:center;color:var(--text-muted);font-family:var(--font-mono);font-size:12px">${h(m.host)} 暂无带起止时间戳的调用区间回执</div>`;
  } else {
    const minT = Math.min(...timed.map(c => Date.parse(c.started_at)));
    const maxT = Math.max(...timed.map(c => Date.parse(c.finished_at || c.observed_at)));
    const spanT = Math.max(1000, maxT - minT);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => shortTime(new Date(minT + spanT * f).toISOString()));
    bodyHtml = `<div class="trace-ruler"><span>AGENT</span><div class="trace-ticks">${ticks.map(t => `<span>${h(t)}</span>`).join('')}</div><span style="text-align:right">TPS / COST</span></div>` +
      timed.map(c => {
        const role = m.roles.find(r => r.peer === c.peer);
        const endIso = c.finished_at || c.observed_at;
        const isLive = !m.connection?.historical && !c.finished_at && Boolean(c.observed_at);
        const unconfirmed = m.connection?.historical && !c.finished_at;
        const startPct = ((Date.parse(c.started_at) - minT) / spanT) * 94;
        const widthPct = Math.max(2, ((Date.parse(endIso) - Date.parse(c.started_at)) / spanT) * 94);
        const durSec = ((Date.parse(endIso) - Date.parse(c.started_at)) / 1000).toFixed(1) + 's';
        const rate = runtimeCallRate(c);
        const label = `${c.verified_model || c.requested_model || 'call'}${isLive ? ' · 实时' : unconfirmed ? ' · 状态未确认' : ''} · ${durSec}`;
        return `<div class="trace-row ${role && ui.selectedId === role.id ? 'selected' : ''}" data-agent="${h(role?.id || '')}">
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <span class="role-avatar" style="width:20px;height:20px;font-size:10px">${h(role?.glyph || '•')}</span>
            <div><div class="mono" style="font-size:12px;font-weight:500">${h(c.peer)}</div><div style="font-size:10.5px;color:var(--text-muted)">${h(durSec)}${isLive ? ' 实时' : unconfirmed ? ' 状态未确认' : ''}</div></div>
          </div>
          <div class="trace-span-track">
            <div class="trace-bar" style="left:${startPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;background:${isLive || role?.state === 'running' ? '#38bdf8' : '#64748b'}" title="${h(label)}">${widthPct >= 24 ? h(label) : ''}</div>
            ${widthPct < 24 ? (startPct > 55
              ? `<span style="position:absolute;right:calc(${(100 - startPct).toFixed(1)}% + 8px);top:4px;font-size:11px;color:var(--text-secondary);white-space:nowrap">${h(label)}</span>`
              : `<span style="position:absolute;left:calc(${(startPct + widthPct).toFixed(1)}% + 8px);top:4px;font-size:11px;color:var(--text-secondary);white-space:nowrap">${h(label)}</span>`) : ''}
          </div>
          <div class="mono" style="text-align:right;font-size:11px;color:var(--text-secondary)">
            <div>${Number.isFinite(rate) ? rate.toFixed(1) + ' tok/s' : '未知'}</div>
            <div style="color:var(--text-muted)">${Number.isFinite(c.estimated_usd) ? '$' + c.estimated_usd.toFixed(3) : '—'}</div>
          </div>
        </div>`;
      }).join('');
  }

  $('#traces-view').innerHTML = `
    <div class="dag-header">
      <div>
        <div class="dag-title">${h(m.name)} · 并行执行时间线</div>
        <div class="dag-sub">最近调用区间 · 点击任意 Span 定位右侧检查器</div>
      </div>
      ${machines.length > 1 ? `<div class="seg-group">${machines.map(x => `<button class="seg-btn ${x.key === m.key ? 'active' : ''}" type="button" data-dag-cluster="${h(x.key)}">${h(x.label)}</button>`).join('')}</div>` : ''}
    </div>
    <div class="trace-board">${bodyHtml}</div>
  `;
}

const DREAM_STATUS_MAP = {
  thinking: ['思考中', 'running'],
  running_tool: ['执行中', 'running'],
  verifying: ['基线校验', 'running'],
  blind_trial: ['盲测中', 'running'],
  governor_takeover: ['管家接管', 'running'],
  completed: ['已完成', 'completed'],
  failed: ['失败', 'failed'],
  idle: ['空闲', 'idle'],
};
const DREAM_KIND_MAP = {
  thought: ['思维', 'thought'],
  command: ['命令', 'command'],
  file: ['文件', 'file'],
  baseline: ['基线', 'baseline'],
  trial: ['盲测', 'trial'],
  governor: ['管家', 'governor'],
  strategist: ['策略', 'strategist'],
  error: ['异常', 'error'],
  done: ['完成', 'baseline'],
};

function dreamPeerEntries() {
  const order = ['governor', 'worker-01', 'worker-02', 'worker-03', 'worker-04', 'worker-05'];
  const peers = oss4Dream?.peers || {};
  const keys = [...order.filter(k => peers[k]), ...Object.keys(peers).filter(k => !order.includes(k))];
  return keys.map(k => peers[k]);
}

function renderDreamView(machines) {
  const el = $('#dream-view');
  if (!el) return;
  const feedScrolls = new Map();
  el.querySelectorAll('[data-dream-feed]').forEach(node => {
    feedScrolls.set(node.dataset.dreamFeed, {
      top: node.scrollTop,
      atBottom: node.scrollTop + node.clientHeight >= node.scrollHeight - 12,
    });
  });

  const entries = dreamPeerEntries();
  const activeSet = new Set(['thinking', 'running_tool', 'verifying', 'blind_trial', 'governor_takeover']);
  const runningCount = entries.filter(p => activeSet.has(p.status)).length;
  const filtered = entries.filter(p => {
    if (dreamFilter === 'all') return true;
    if (dreamFilter === 'running') return activeSet.has(p.status);
    return p.peer === dreamFilter;
  });

  const filterBtns = [
    {id: 'all', label: `全部 (${entries.length})`},
    {id: 'running', label: `运行中 (${runningCount})`},
    ...entries.map(p => ({id: p.peer, label: p.peer})),
  ];

  const cardsHtml = filtered.length
    ? filtered.map(p => {
        const [stLabel, stCls] = DREAM_STATUS_MAP[p.status] || [p.status || '未知', 'idle'];
        const isLive = activeSet.has(p.status);
        const accent = peerColors[p.peer] || '#38bdf8';
        const base = p.baselines || {};
        const scores = p.scores || {};
        const pills = [];
        if (p.stage) pills.push(`<span class="dream-pill">${h(p.stage)}${p.phase ? ' · ' + h(p.phase) : ''}</span>`);
        if (Number.isFinite(p.step_count) && p.step_count > 0) pills.push(`<span class="dream-pill">步数 ${p.step_count}</span>`);
        if (Number.isFinite(base.oracle)) {
          const ok = base.oracle >= 0.99;
          pills.push(`<span class="dream-pill ${ok ? 'good' : 'bad'}">Oracle ${base.oracle.toFixed(2)}</span>`);
        }
        if (Number.isFinite(base.nop)) {
          const ok = base.nop <= 0.01;
          pills.push(`<span class="dream-pill ${ok ? 'good' : 'bad'}">NOP ${base.nop.toFixed(2)}</span>`);
        }
        if (Number.isFinite(scores.sol_latest)) {
          const ok = scores.sol_latest < 0.45;
          pills.push(`<span class="dream-pill ${ok ? 'good' : 'warn'}">Sol ${scores.sol_latest.toFixed(3)}</span>`);
        }
        if (Number.isFinite(scores.astra_final)) {
          const ok = scores.astra_final < 0.45;
          pills.push(`<span class="dream-pill ${ok ? 'good' : 'warn'}">Astra ${scores.astra_final.toFixed(3)}</span>`);
        }
        if (Number.isFinite(p.recovery_round) && p.recovery_round > 0) {
          pills.push(`<span class="dream-pill warn">接管×${p.recovery_round}</span>`);
        }
        const events = Array.isArray(p.recent_events) ? p.recent_events : [];
        const feedHtml = events.length
          ? events.map(ev => {
              const [kLabel, kCls] = DREAM_KIND_MAP[ev.kind] || [ev.kind || '事件', 'thought'];
              return `<div class="dream-event">
                <span class="dream-event-time">${h(shortTime(ev.at))}</span>
                <span class="dream-event-kind ${h(kCls)}">${h(kLabel)}</span>
                <span class="dream-event-text">${h(ev.text || '')}</span>
              </div>`;
            }).join('')
          : '<div style="color:var(--text-dim);font-size:11px;padding:14px 6px;text-align:center">暂无实时流事件</div>';

        const tokSummary = (p.tokens_in || p.tokens_out)
          ? ` · 入 ${fmtTok(p.tokens_in || 0)} / 出 ${fmtTok(p.tokens_out || 0)}`
          : '';
        return `<article class="dream-card ${isLive ? 'is-live' : ''}" style="--dream-accent:${accent}">
          <div class="dream-card-head">
            <div class="dream-card-ident">
              <div class="role-avatar">${h(p.peer === 'governor' ? 'G' : String(p.peer || '').slice(-2))}</div>
              <div style="min-width:0">
                <div class="dream-card-title">
                  <span class="mono">${h(p.peer)}</span>
                  <span style="font-weight:500;color:var(--text-secondary)">${h(p.label || p.role || '')}</span>
                </div>
                <div class="dream-card-sub">${h(p.model || '')} · ${h(p.effort || '')} · 更新 ${h(shortTime(p.updated_at))}${h(tokSummary)}</div>
              </div>
            </div>
            <span class="status-label ${h(stCls)}" style="flex-shrink:0"><span class="dot"></span>${h(stLabel)}</span>
          </div>
          <div class="dream-pill-row">${pills.join('')}</div>
          <div class="dream-action-box">
            <div class="dream-box-label">当前动作</div>
            <div>${h(p.current_action || '等待指令')}</div>
          </div>
          ${p.latest_thought ? `<div class="dream-thought-box">
            <div class="dream-box-label">最新思维 / 汇报</div>
            <div>${h(p.latest_thought)}</div>
          </div>` : ''}
          <div class="dream-feed" data-dream-feed="${h(p.peer)}">${feedHtml}</div>
        </article>`;
      }).join('')
    : `<div class="criterion-box" style="text-align:center;padding:28px">
        ${oss4Enabled ? '等待 222 Dream 实时流写入（每 2.5 秒自动刷新）…' : '未启用 OSS4 实时模式'}
      </div>`;

  el.innerHTML = `<div class="dream-shell">
    <div class="dream-header">
      <div>
        <div class="dag-title">✦ Dream · Worker 实时思维与行动流</div>
        <div class="dag-sub">实时解析 222 Codex JSONL 事件与基线/盲测进度 · 活跃 ${runningCount}/${entries.length} · 管家${oss4Dream?.manager_alive === false ? '离线' : '在线'} · 刷新 ${h(shortTime(oss4Dream?.at))}</div>
      </div>
      <div class="dream-filters">
        ${filterBtns.map(b => `<button class="peer-filter-btn ${dreamFilter === b.id ? 'active' : ''}" type="button" data-dream-filter="${h(b.id)}">${h(b.label)}</button>`).join('')}
      </div>
    </div>
    <div class="dream-grid">${cardsHtml}</div>
  </div>`;

  el.querySelectorAll('[data-dream-feed]').forEach(node => {
    const prev = feedScrolls.get(node.dataset.dreamFeed);
    if (!prev || prev.atBottom) {
      node.scrollTop = node.scrollHeight;
    } else {
      node.scrollTop = prev.top;
    }
  });
}

/* ================= FLOATING TELEMETRY WINDOW ================= */
function buildSvgChart(wrapEl, seriesTracks, field, unit, emptyMsg, selectedKey = null) {
  const allPts = seriesTracks.flatMap(t => t.points).filter(p => Number.isFinite(p[field]));
  if (!allPts.length) {
    return `<div style="height:100%;display:grid;place-items:center;font-family:var(--font-mono);font-size:11px;color:var(--text-muted);text-align:center;padding:0 12px">${h(emptyMsg || '暂无区间记录')}</div>`;
  }
  const W = Math.max(240, Math.round(wrapEl?.clientWidth || 330));
  const H = Math.max(116, Math.round(wrapEl?.clientHeight || 152));
  const padL = 44, padR = 14, padT = 10, padB = 22;
  const maxVal = Math.max(...allPts.map(p => p[field]), 0.0001) * 1.12;
  const minT = Math.min(...allPts.map(p => p.time));
  const maxT = Math.max(...allPts.map(p => p.time));
  const spanT = Math.max(1, maxT - minT);
  const gradKey = unit === '$' ? 'cost' : 'tps';

  let grid = '';
  for (let i = 0; i <= 2; i++) {
    const y = padT + ((H - padT - padB) * i) / 2;
    const val = maxVal * (1 - i / 2);
    const lbl = unit === '$' ? (val >= 10 ? '$' + val.toFixed(0) : '$' + val.toFixed(2)) : val.toFixed(0);
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="2 3"/>
      <text x="${padL - 7}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#7c8799" font-family="var(--font-mono)" font-size="10">${lbl}</text>`;
  }
  const xTicks = minT === maxT ? [minT] : [minT, minT + spanT * 0.5, maxT];
  xTicks.forEach((t, i) => {
    const x = minT === maxT ? (padL + W - padR) / 2 : padL + ((W - padL - padR) * (t - minT)) / spanT;
    const anchor = i === 0 && xTicks.length > 1 ? 'start' : i === xTicks.length - 1 && xTicks.length > 1 ? 'end' : 'middle';
    grid += `<text x="${x.toFixed(1)}" y="${H - 4}" text-anchor="${anchor}" fill="#7c8799" font-family="var(--font-mono)" font-size="10">${shortTime(new Date(t).toISOString())}</text>`;
  });

  const ordered = selectedKey
    ? [...seriesTracks.filter(t => t.key !== selectedKey), ...seriesTracks.filter(t => t.key === selectedKey)]
    : seriesTracks;
  let paths = '';
  ordered.forEach((tr, ti) => {
    const pts = tr.points.filter(p => Number.isFinite(p[field])).map(p => {
      const x = minT === maxT ? (padL + W - padR) / 2 : padL + ((W - padL - padR) * (p.time - minT)) / spanT;
      const y = padT + (H - padT - padB) * (1 - p[field] / maxVal);
      return [x, y, p[field], p.at];
    });
    if (!pts.length) return;
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    const isSel = Boolean(selectedKey && tr.key === selectedKey);
    const isDim = Boolean(selectedKey && tr.key !== selectedKey);
    const sAttr = tr.key ? ` data-chart-series="${h(tr.key)}"` : '';
    let groupBody = '';
    if ((seriesTracks.length === 1 || isSel) && pts.length > 1) {
      const gid = `grad-${gradKey}-${ti}`;
      const area = `${d} L${pts.at(-1)[0].toFixed(1)},${H - padB} L${pts[0][0].toFixed(1)},${H - padB} Z`;
      groupBody += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${tr.color}" stop-opacity="${isSel ? '0.24' : '0.20'}"/><stop offset="100%" stop-color="${tr.color}" stop-opacity="0.01"/></linearGradient></defs><path d="${area}" fill="url(#${gid})"/>`;
    }
    groupBody += `<path class="chart-line" d="${d}" fill="none" stroke="${tr.color}" stroke-width="${isSel ? 2.4 : seriesTracks.length === 1 ? 1.8 : 1.5}" stroke-linecap="round" stroke-linejoin="round" ${tr.dashed ? 'stroke-dasharray="4 3"' : ''}/>`;
    if (tr.key) {
      groupBody += `<path class="chart-line-hit" d="${d}" fill="none" stroke="transparent" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"${sAttr}><title>${h(tr.name)} · ${isSel ? '再次点击取消选中' : '点击选中此曲线'}</title></path>`;
    }
    const step = Math.max(1, Math.ceil(pts.length / 22));
    pts.forEach((p, idx) => {
      if (idx % step === 0 || idx === pts.length - 1) {
        groupBody += `<circle class="chart-dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${isSel ? 3.2 : 2.6}" fill="#0d1016" stroke="${tr.color}" stroke-width="1.5"${sAttr}><title>${h(tr.name)} · ${shortTime(p[3])}: ${unit === '$' ? fmtUsdExact(p[2]) : p[2].toFixed(1) + ' tok/s'}</title></circle>`;
      }
    });
    paths += `<g class="chart-series ${isSel ? 'selected' : ''} ${isDim ? 'dimmed' : ''}"${sAttr}>${groupBody}</g>`;
  });

  return `<svg class="chart-svg" data-chart-bg="1" viewBox="0 0 ${W} ${H}">${grid}${paths}</svg>`;
}

function positionFloatingDock(pos = (ui.dockUserDragged ? ui.dockPos : null)) {
  const dock = $('#telemetry-dock');
  const host = dock?.parentElement;
  if (!dock || !host || ui.dockCollapsed) return;
  const pad = 14;
  const maxX = Math.max(pad, host.clientWidth - dock.offsetWidth - pad);
  const maxY = Math.max(pad, host.clientHeight - dock.offsetHeight - pad);
  const defX = Math.max(pad, Math.round((host.clientWidth - dock.offsetWidth) / 2));
  const x = Math.max(pad, Math.min(maxX, pos ? pos.x : defX));
  const y = Math.max(pad, Math.min(maxY, pos ? pos.y : maxY));
  if (ui.dockPos && ui.dockPos.x === x && ui.dockPos.y === y && dock.style.left === `${x}px` && dock.style.top === `${y}px` && dock.style.bottom === 'auto') {
    return;
  }
  ui.dockPos = {x, y};
  dock.style.left = `${x}px`;
  dock.style.top = `${y}px`;
  dock.style.bottom = 'auto';
}

function renderTelemetryDock(machines) {
  const multi = machines.length > 1;
  const minutes = ui.dockRange === 'all' ? null : Number(ui.dockRange);

  if (!ui.dockCollapsed) {
    $('#dock-machine-group').innerHTML = (multi ? `<button class="seg-btn dock-mac-btn ${ui.dockMachine === 'all' ? 'active' : ''}" type="button" data-dock-machine="all">全部</button>` : '') +
      machines.map(m => `<button class="seg-btn dock-mac-btn ${ui.dockMachine === m.key ? 'active' : ''}" type="button" data-dock-machine="${h(m.key)}" title="${h(m.label)}">${h(multi && machines.length >= 3 ? m.shortLabel : m.label)}</button>`).join('');
    $$('[data-range]').forEach(b => b.classList.toggle('active', b.dataset.range === ui.dockRange));
  }

  const tpsWrap = $('#tps-chart-wrap');
  const costWrap = $('#cost-chart-wrap');

  if (!liveMode) {
    const m = machines.find(x => x.key === ui.dockMachine) || machines[0];
    $('#fab-summary').textContent = `${m?.tps !== null ? m.tps.toFixed(1) + ' tok/s' : '—'} · ${fmtUsd(m?.cost)}`;
    if (ui.dockCollapsed) return;
    const pts = (m?.demoSeries || []).map((b, i) => ({time: Date.now() - (22 - i) * 60000, at: new Date(Date.now() - (22 - i) * 60000).toISOString(), rate: b.tps, cost: b.knownCost}));
    let acc = 0;
    const cumPts = pts.map(p => ({...p, cost: (acc += p.cost)}));
    $('#dock-tps').textContent = m?.tps !== null ? m.tps.toFixed(1) : '—';
    $('#dock-cost').textContent = fmtUsd(m?.cost);
    $('#dock-cov').textContent = m?.coverage || '';
    $('#peer-filter-row').innerHTML = '';
    $('#chart-tps-peak').textContent = '示例趋势';
    $('#chart-cost-total').textContent = fmtUsd(acc);
    tpsWrap.innerHTML = buildSvgChart(tpsWrap, [{name: m?.name || 'Demo', color: '#38bdf8', points: cumPts}], 'rate', 'tps');
    costWrap.innerHTML = buildSvgChart(costWrap, [{name: m?.name || 'Demo', color: '#cbd5e1', points: cumPts}], 'cost', '$');
    return;
  }

  if (ui.dockMachine === 'all' && multi) {
    const palette = ['#38bdf8', '#94a3b8', '#a78bfa'];
    const visibleMachines = machines.filter(m => !ui.hiddenChartSeries.has(m.key));
    if (ui.selectedChartSeries && !visibleMachines.some(m => m.key === ui.selectedChartSeries)) {
      ui.selectedChartSeries = null;
    }
    if (ui.dockCollapsed) {
      let shownTps = null, shownCost = null;
      if (minutes === null) {
        const selMachine = ui.selectedChartSeries ? visibleMachines.find(m => m.key === ui.selectedChartSeries) : null;
        if (selMachine) {
          const t = selMachine.totalTps ?? selMachine.tps;
          const c = selMachine.totalCost ?? selMachine.cost;
          shownTps = Number.isFinite(t) ? t : null;
          shownCost = Number.isFinite(c) ? c : null;
        } else {
          shownTps = visibleMachines.map(m => m.totalTps ?? m.tps).find(Number.isFinite) ?? null;
          const costs = visibleMachines.map(m => m.totalCost ?? m.cost).filter(Number.isFinite);
          shownCost = costs.length ? costs.reduce((a, b) => a + b, 0) : null;
        }
      } else {
        const winStatsByKey = new Map();
        let totalCost = 0, costCount = 0;
        for (const m of visibleMachines) {
          const series = runtimeChartSeries(m.allCalls || m.calls, minutes, m.nowMs);
          const ws = runtimeUsageStats(series.map(s => s.call));
          winStatsByKey.set(m.key, ws);
          if (Number.isFinite(ws.cost)) { totalCost += ws.cost; costCount++; }
        }
        const selMachine = ui.selectedChartSeries ? visibleMachines.find(m => m.key === ui.selectedChartSeries) : null;
        const selStats = selMachine ? winStatsByKey.get(selMachine.key) : null;
        const firstWinTps = visibleMachines.map(m => winStatsByKey.get(m.key)?.rate).find(Number.isFinite) ?? null;
        shownTps = selStats ? (Number.isFinite(selStats.rate) ? selStats.rate : null) : firstWinTps;
        shownCost = selStats ? (Number.isFinite(selStats.cost) ? selStats.cost : null) : (costCount ? totalCost : null);
      }
      $('#fab-summary').textContent = `${shownTps !== null ? shownTps.toFixed(1) + ' tok/s' : 'TPS 未知'} · ${shownCost !== null ? fmtUsd(shownCost) : '—'}`;
      return;
    }

    const tpsTracks = [], costTracks = [];
    let totalCost = 0, costCount = 0;
    const winStatsByKey = new Map();
    machines.forEach((m, i) => {
      if (ui.hiddenChartSeries.has(m.key)) return;
      const series = runtimeChartSeries(m.allCalls || m.calls, minutes, m.nowMs);
      const ws = runtimeUsageStats(series.map(s => s.call));
      winStatsByKey.set(m.key, ws);
      const tr = runtimeChartTracks(series, m.roles, 'all')[0];
      if (tr?.points?.length) {
        tpsTracks.push({...tr, key: m.key, name: m.label, color: palette[i % palette.length], dashed: i > 0});
        costTracks.push({...tr, key: m.key, name: m.label, color: palette[i % palette.length], dashed: i > 0});
      }
      if (Number.isFinite(ws.cost)) { totalCost += ws.cost; costCount++; }
    });
    const selMachine = ui.selectedChartSeries ? visibleMachines.find(m => m.key === ui.selectedChartSeries) : null;
    const selStats = selMachine ? winStatsByKey.get(selMachine.key) : null;
    const firstWinTps = visibleMachines.map(m => winStatsByKey.get(m.key)?.rate).find(Number.isFinite) ?? null;
    const shownTps = selStats ? (Number.isFinite(selStats.rate) ? selStats.rate : null) : firstWinTps;
    const shownCost = selStats ? (Number.isFinite(selStats.cost) ? selStats.cost : null) : (costCount ? totalCost : null);
    $('#dock-tps').textContent = shownTps !== null ? shownTps.toFixed(1) : '未知';
    $('#dock-cost').textContent = shownCost !== null ? fmtUsd(shownCost) : '未知';
    $('#dock-cov').textContent = selMachine
      ? `已选 ${selMachine.shortLabel} · 再点取消`
      : `${visibleMachines.length}/${machines.length} 来源对比`;
    $('#fab-summary').textContent = `${shownTps !== null ? shownTps.toFixed(1) + ' tok/s' : 'TPS 未知'} · ${shownCost !== null ? fmtUsd(shownCost) : '—'}`;
    $('#peer-filter-row').innerHTML = machines.map((m, i) => {
      const visible = !ui.hiddenChartSeries.has(m.key);
      const isSel = ui.selectedChartSeries === m.key;
      return `<button class="peer-filter-btn ${visible ? 'active' : 'muted'} ${isSel ? 'series-selected' : ''}" type="button" data-series-toggle="${h(m.key)}" title="${visible ? '点击隐藏 ' + h(m.shortLabel) + ' 曲线' : '点击显示 ' + h(m.shortLabel) + ' 曲线'}">
        <span class="peer-dot" style="background:${palette[i % palette.length]};opacity:${visible ? 1 : 0.3}"></span>${h(m.shortLabel)}
      </button>`;
    }).join('');
    $('#chart-tps-peak').textContent = selMachine
      ? `${selMachine.shortLabel} · ${shownTps !== null ? shownTps.toFixed(1) + ' tok/s' : 'TPS 未知'}`
      : (shownTps !== null ? `当前 ${shownTps.toFixed(1)} tok/s` : 'TPS 未知');
    $('#chart-cost-total').textContent = selMachine
      ? `${selMachine.shortLabel} · ${shownCost !== null ? fmtUsd(shownCost) : '未知'}`
      : (costCount ? `合计 ${fmtUsd(totalCost)}` : '未知');
    const emptyHint = !visibleMachines.length ? '已隐藏全部曲线 · 点击上方标签重新显示' : '暂无区间数据';
    tpsWrap.innerHTML = buildSvgChart(tpsWrap, tpsTracks, 'rate', 'tps', emptyHint, ui.selectedChartSeries);
    costWrap.innerHTML = buildSvgChart(costWrap, costTracks, 'cost', '$', emptyHint, ui.selectedChartSeries);
    return;
  }

  const m = machines.find(x => x.key === ui.dockMachine) || machines[0];
  if (!m) return;
  if (ui.dockCollapsed) {
    let rateText, costShort;
    if (minutes === null && ui.dockPeer === 'all') {
      rateText = m.tps !== null ? m.tps.toFixed(1) : '未知';
      costShort = Number.isFinite(m.cost) ? (m.costPartial ? '部分 ' : '') + fmtUsd(m.cost) : '未知';
    } else {
      const series = runtimeChartSeries(m.calls, minutes, m.nowMs);
      const scopeCalls = ui.dockPeer === 'all' || ui.dockPeer === 'agents' ? series : series.filter(s => s.call.peer === ui.dockPeer);
      const st = runtimeUsageStats(scopeCalls.map(s => s.call));
      const ro = runtimeUsageReadout(st, m.pricing);
      rateText = ro.rate;
      costShort = Number.isFinite(st.cost) ? (st.priced < st.count ? '部分 ' : '') + fmtUsd(st.cost) : '未知';
    }
    $('#fab-summary').textContent = `${m.shortLabel}${m.selectedGroupId && m.selectedGroupId !== 'all' ? '/' + m.selectedGroupId : ''} · ${rateText !== '未知' ? rateText + ' tok/s' : 'TPS 未知'} · ${costShort}`;
    return;
  }
  const series = runtimeChartSeries(m.calls, minutes, m.nowMs);
  const scopeCalls = ui.dockPeer === 'all' || ui.dockPeer === 'agents' ? series : series.filter(s => s.call.peer === ui.dockPeer);
  const st = runtimeUsageStats(scopeCalls.map(s => s.call));
  const ro = runtimeUsageReadout(st, m.pricing);
  $('#dock-tps').textContent = ro.rate;
  $('#dock-tps-wrap').title = ro.rateTitle;
  const costShort = Number.isFinite(st.cost) ? (st.priced < st.count ? '部分 ' : '') + fmtUsd(st.cost) : '未知';
  $('#dock-cost').textContent = costShort;
  $('#dock-cost-wrap').title = ro.costTitle;
  const grpTag = m.selectedGroupId && m.selectedGroupId !== 'all' ? `${m.selectedGroupId} · ` : '';
  $('#dock-cov').textContent = grpTag + ro.coverage;
  $('#fab-summary').textContent = `${m.shortLabel}${m.selectedGroupId && m.selectedGroupId !== 'all' ? '/' + m.selectedGroupId : ''} · ${ro.rate !== '未知' ? ro.rate + ' tok/s' : 'TPS 未知'} · ${costShort}`;

  const peerBtns = [
    {id: 'all', label: '汇总', title: '整机汇总', color: '#38bdf8'},
    {id: 'agents', label: '分角色', title: '叠加各角色曲线', color: '#94a3b8'},
    ...m.roles.map(r => ({id: r.peer, label: r.glyph, title: `${r.peer} · ${r.roleLabel}`, color: r.color})),
  ];
  $('#peer-filter-row').innerHTML = peerBtns.map(b => `<button class="peer-filter-btn ${ui.dockPeer === b.id ? 'active' : ''}" type="button" data-peer-filter="${h(b.id)}" title="${h(b.title)}">
    ${ui.dockPeer === 'agents' || ui.dockPeer === b.id ? `<span class="peer-dot" style="background:${b.color}"></span>` : ''}${h(b.label)}
  </button>`).join('');

  const rawTracks = runtimeChartTracks(series, m.roles, ui.dockPeer);
  const tpsTracks = rawTracks.map(t => ({...t, key: t.id, color: ui.dockPeer === 'agents' ? (peerColors[t.id] || '#38bdf8') : '#38bdf8'}));
  const costTracks = rawTracks.map(t => ({...t, key: t.id, color: ui.dockPeer === 'agents' ? (peerColors[t.id] || '#cbd5e1') : '#cbd5e1'}));
  const selTrackKey = ui.dockPeer === 'agents' && tpsTracks.some(t => t.key === ui.selectedChartSeries) ? ui.selectedChartSeries : null;
  if (ui.dockPeer !== 'agents') ui.selectedChartSeries = null;
  const selRole = selTrackKey ? m.roles.find(r => r.peer === selTrackKey) : null;
  const validTps = tpsTracks.flatMap(t => t.points).map(p => p.rate).filter(Number.isFinite);

  $('#chart-tps-peak').textContent = selRole
    ? `${selRole.peer} · ${selRole.tps !== null ? selRole.tps.toFixed(1) + ' tok/s' : 'TPS 未知'}`
    : (validTps.length ? `峰值 ${Math.max(...validTps).toFixed(1)} tok/s` : 'TPS 未知');
  $('#chart-cost-total').textContent = selRole
    ? `${selRole.peer} · ${fmtUsdExact(selRole.cost)}`
    : (Number.isFinite(st.cost) ? `${st.priced < st.count ? '部分 ' : ''}${fmtUsdExact(st.cost)}` : '未知');
  tpsWrap.innerHTML = buildSvgChart(tpsWrap, tpsTracks, 'rate', 'tps', `${m.host} 区间响应缺少起止计时 · TPS 暂不可归因`, selTrackKey);
  costWrap.innerHTML = buildSvgChart(costWrap, costTracks, 'cost', '$', '暂无可估算费用记录', selTrackKey);
}

/* ================= RIGHT CONTEXTUAL INSPECTOR ================= */
function renderInspector(machines) {
  const el = $('#inspector');
  el.classList.toggle('collapsed', !ui.inspectorOpen);
  if (!ui.inspectorOpen) return;

  if (!ui.selectedType || !ui.selectedId) {
    el.innerHTML = `
      <div class="insp-header">
        <div>
          <div class="insp-breadcrumb"><span>WORKBENCH</span><span>/</span><span>未选中对象</span></div>
          <div class="insp-title-row"><span class="insp-title">多机运行总览</span></div>
        </div>
        <button class="insp-close" type="button" id="close-insp" aria-label="关闭检查器">✕</button>
      </div>
      <div class="insp-scroll">
        <div class="criterion-box" style="margin-bottom:12px">点击画布中的机器、节点、连线或阶段查看详情；再次点击当前选中项可取消选择。</div>
        <div style="font-size:10.5px;font-family:var(--font-mono);color:var(--text-muted);margin-bottom:8px">项目来源 (${machines.length})</div>
        ${machines.map(m => `<div class="task-item" style="cursor:pointer" data-focus-cluster="${h(m.key)}">
            <div class="task-item-top">
              <span class="mono" style="font-weight:600;font-size:12px">${h(m.name)}</span>
              <span class="proto-badge">${h(m.currentStage)} · ${m.acceptedStages}/${m.totalStages}</span>
            </div>
            <div class="task-meta-row" style="justify-content:space-between;margin-top:5px">
              <span>${h(m.host)}</span>
              <span>TPS ${m.tps !== null ? m.tps.toFixed(1) : '—'} · ${fmtUsd(m.cost)}</span>
            </div>
            ${m.alertItems?.length ? `<div class="alert-inline-strip" data-open-alert="${h(m.key)}" title="${h(m.alertItems[0].detail)}"><span>▲</span><span style="overflow:hidden;text-overflow:ellipsis">${h(m.alertItems[0].title)}</span></div>` : ''}
          </div>`).join('')}
      </div>`;
    return;
  }

  if (ui.selectedType === 'cluster') {
    const m = machines.find(x => x.key === ui.selectedId) || machines[0];
    if (!m) return;
    const running = m.roles.filter(r => r.state === 'running').length;
    const isClusterFocused = focusedMachineKey(machines) === m.key;
    el.innerHTML = `
      <div class="insp-header">
        <div>
          <div class="insp-breadcrumb"><span>${h(m.host)}</span><span>/</span><span>机器总览</span></div>
          <div class="insp-title-row">
            <span class="insp-title">${h(m.name)}</span>
            ${isClusterFocused ? '<span class="focus-pill"><span class="fdot"></span>当前焦点</span>' : ''}
          </div>
        </div>
        <button class="insp-close" type="button" id="close-insp" aria-label="关闭检查器">✕</button>
      </div>
      <div class="insp-model-bar">
        <span>${h(m.os)}</span>
        ${connectionBadge(m)}
      </div>
      <div class="insp-kpis">
        <div class="insp-kpi-box"><div class="lbl">当前阶段</div><div class="val">${h(m.currentStage)}</div><div class="sub">${m.acceptedStages}/${m.totalStages} 验收</div></div>
        <div class="insp-kpi-box"><div class="lbl">TPS</div><div class="val">${m.tps !== null ? m.tps.toFixed(1) : '未知'}</div><div class="sub">${running} 运行中</div></div>
        <div class="insp-kpi-box" title="${h(m.costTitle || '')}"><div class="lbl">Est. Cost</div><div class="val">${fmtUsd(m.cost)}</div><div class="sub">${h(m.coverage)}</div></div>
      </div>
      <div class="insp-scroll">
        ${m.alertItems?.length ? `<div class="alert-banner">${m.alertItems.map(a => `<button class="alert-banner-item" type="button" ${a.kind === 'stage' ? `data-stage="${h(a.id)}"` : a.kind === 'agent' ? `data-agent="${h(a.id)}"` : ''}>
          <div class="alert-banner-title"><span>▲</span><span>${h(a.title)}</span></div>
          <div class="alert-banner-detail">${h(a.detail)}</div>
        </button>`).join('')}</div>` : ''}
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="mini-btn primary" type="button" style="flex:1;justify-content:center;height:28px" data-enter-scope="${h(m.key)}">${ui.scope === m.key ? '返回全部集群' : '放大单机拓扑视图 →'}</button>
          <button class="mini-btn" type="button" style="height:28px" data-jump-dag="${h(m.key)}">查看总流程</button>
          ${m.link ? `<a class="mini-btn" style="height:28px" href="${h(m.link)}" target="_blank" rel="noreferrer">源看板 ↗</a>` : ''}
        </div>
        ${m.groups?.length ? `<div style="font-size:10.5px;font-family:var(--font-mono);color:var(--text-muted);margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
          <span>A2A 工作组 (${m.groups.length}) · 整机合计 ${fmtUsd(m.totalCost)}</span>
          ${m.selectedGroupId !== 'all' ? `<button class="mini-btn" type="button" style="height:20px;padding:0 7px;font-size:10px" data-group-filter="${h(m.key)}:all">显示全部组</button>` : ''}
        </div>
        ${m.groups.map(g => {
          const {active: isActive, label: activityLabel} = groupActivity(m, g);
          const sel = m.selectedGroupId === g.id;
          return `<div class="task-item ${sel ? 'expanded' : ''}" style="cursor:pointer" data-group-filter="${h(m.key)}:${h(sel ? 'all' : g.id)}">
            <div class="task-item-top">
              <span style="display:flex;align-items:center;gap:6px"><span class="mono" style="font-weight:600;font-size:12px">${h(g.id)}</span><span style="color:var(--text-secondary);font-size:11px">${h(g.name)}</span></span>
              <span class="status-label ${isActive ? 'running' : activityLabel === '状态未确认' ? 'unconfirmed' : 'completed'}" style="padding:2px 7px;font-size:10px"><span class="dot"></span>${activityLabel}</span>
            </div>
            <div class="task-meta-row" style="justify-content:space-between;margin-top:5px">
              <span>阶段 ${h(g.stages.join('/'))} · 任务 ${g.tasksDone}/${g.tasksTotal}</span>
              <span>TPS ${g.tps !== null ? g.tps.toFixed(1) : '—'} · Cost ${fmtUsd(g.cost)}</span>
            </div>
          </div>`;
        }).join('')}` : ''}
        <div style="font-size:10.5px;font-family:var(--font-mono);color:var(--text-muted);margin-bottom:8px;margin-top:${m.groups?.length ? '10px' : '0'}">集群实例 (${m.roles.length}) · 点击联动定位</div>
        ${m.roles.map(r => `<div class="task-item" style="cursor:pointer" data-agent="${h(r.id)}">
          <div class="task-item-top">
            <span style="display:flex;align-items:center;gap:7px"><span class="role-avatar" style="width:20px;height:20px;font-size:10px">${h(r.glyph)}</span><span class="mono" style="font-weight:600;font-size:12px">${h(r.name)}</span><span style="color:var(--text-muted);font-size:11px">${h(r.roleLabel)}</span></span>
            <span class="status-label ${h(r.state)}" style="padding:2px 7px;font-size:10.5px"><span class="dot"></span>${h(statusZh(r.state))}</span>
          </div>
          <div class="task-meta-row" style="justify-content:space-between;margin-top:6px">
            <span>${h(r.stage)} · TPS ${r.tps !== null ? r.tps.toFixed(1) : '未知'}</span>
            <span>Cost ${fmtUsd(r.cost)} · ${r.tasksDone}/${r.tasksTotal}</span>
          </div>
        </div>`).join('')}
      </div>`;
    return;
  }

  if (ui.selectedType === 'stage') {
    const [mKey, stId] = String(ui.selectedId).split(':');
    const m = machines.find(x => x.key === mKey);
    const st = m?.stages.find(s => s.id === stId);
    if (!m || !st) return;
    const stCls = st.uiStatus === 'passed' ? 'completed' : st.uiStatus === 'active' ? 'running' : st.uiStatus === 'repair' ? 'failed' : 'waiting';
    const allTasks = fleet.tasks.filter(t => t.cluster_id === m.roles[0]?.cluster_id);
    const stageTasks = st.tasks || [];
    el.innerHTML = `
      <div class="insp-header">
        <div>
          <div class="insp-breadcrumb"><span>${h(m.name)}</span><span>/</span><span>${h(st.phase || '阶段')}</span></div>
          <div class="insp-title-row">
            <span class="insp-title">${h(st.id)} · ${h(st.name)}</span>
            <span class="status-label ${stCls}"><span class="dot"></span>${h(gateZh(st.status))}</span>
          </div>
        </div>
        <button class="insp-close" type="button" id="close-insp" aria-label="关闭检查器">✕</button>
      </div>
      <div class="insp-kpis">
        <div class="insp-kpi-box"><div class="lbl">前置</div><div class="val">${st.depends?.length ? h(st.depends.join(', ')) : '无'}</div><div class="sub">DAG Gate</div></div>
        <div class="insp-kpi-box"><div class="lbl">证据</div><div class="val">${st.evidence?.length || 0}</div><div class="sub">条引用</div></div>
        <div class="insp-kpi-box"><div class="lbl">决定时间</div><div class="val" style="font-size:12px">${h(shortTime(st.gate?.at))}</div><div class="sub">${h(gateZh(st.gate?.decision || st.status))}</div></div>
      </div>
      <div class="insp-scroll">
        ${st.uiStatus === 'repair' ? (() => {
          const item = m.alertItems?.find(a => a.kind === 'stage' && a.id === `${m.key}:${st.id}`);
          return `<div class="alert-banner">
            <div class="alert-banner-title"><span>▲</span><span>红标原因：${h(gateZh(st.status))}</span></div>
            <div class="alert-banner-detail">${h(item ? item.detail : '阶段门禁未通过，正在整改或等待复审')}</div>
          </div>`;
        })() : ''}
        <div style="font-size:10.5px;font-family:var(--font-mono);color:var(--text-muted);margin-bottom:6px">验收条件</div>
        <div class="criterion-box">${h(st.criterion || '无验收条件')}</div>
        ${liveMode && (st.evidence?.length || st.gate?.review_task_id) ? `<button class="mini-btn primary" type="button" style="margin-bottom:12px" data-tech-stage="${h(m.key)}:${h(st.id)}">查看阶段技术详情</button>` : ''}
        <div style="font-size:10.5px;font-family:var(--font-mono);color:var(--text-muted);margin-bottom:8px">已分配任务 (${stageTasks.length})</div>
        ${stageTasks.length ? stageTasks.slice(0, 30).map(t => taskCardMarkup(t, allTasks)).join('') : '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12px;border:1px dashed var(--border-subtle);border-radius:8px">该阶段暂无任务记录</div>'}
      </div>`;
    return;
  }

  if (ui.selectedType === 'edge') {
    const [mKey, rel] = String(ui.selectedId).split(':');
    const [fromPeer, toPeer] = (rel || '').split('->');
    const m = machines.find(x => x.key === mKey);
    const target = m?.roles.find(r => r.peer === toPeer);
    if (!m || !target) return;
    el.innerHTML = `
      <div class="insp-header">
        <div>
          <div class="insp-breadcrumb"><span>${h(m.name)}</span><span>/</span><span>协作链路</span></div>
          <div class="insp-title-row"><span class="insp-title mono">${h(fromPeer)} ⇄ ${h(toPeer)}</span></div>
        </div>
        <button class="insp-close" type="button" id="close-insp" aria-label="关闭检查器">✕</button>
      </div>
      <div class="insp-kpis">
        <div class="insp-kpi-box"><div class="lbl">派单</div><div class="val">${target.dispatchesIn}</div><div class="sub">SendTask</div></div>
        <div class="insp-kpi-box"><div class="lbl">回调</div><div class="val">${target.callbacksOut}</div><div class="sub">Callback</div></div>
        <div class="insp-kpi-box"><div class="lbl">状态</div><div class="val" style="font-size:12px">${h(statusZh(target.state))}</div><div class="sub">${h(target.stage)}</div></div>
      </div>
      <div class="insp-scroll">
        <div class="criterion-box">最近任务：${h(target.liveTask)}</div>
        <button class="mini-btn primary" type="button" style="width:100%;justify-content:center;height:28px" data-agent="${h(target.id)}">查看 ${h(target.name)} 节点详情 →</button>
      </div>`;
    return;
  }

  const allRoles = machines.flatMap(m => m.roles);
  const r = allRoles.find(x => x.id === ui.selectedId) || allRoles[0];
  if (!r) return;
  const m = machines.find(x => x.key === r.machineKey) || machines[0];
  const allTasks = fleet.tasks.filter(t => t.cluster_id === r.cluster_id);
  const cIn = r.stats?.counts?.input_tokens?.total ?? null;
  const cCache = r.stats?.counts?.cached_input_tokens?.total ?? null;
  const cOut = r.stats?.counts?.output_tokens?.total ?? null;
  const cReason = r.stats?.counts?.reasoning_output_tokens?.total ?? null;
  const hasTok = Number.isFinite(cIn) && cIn > 0;
  const freshIn = hasTok ? Math.max(0, cIn - (cCache || 0)) : 0;
  const totalVis = (freshIn + (cCache || 0) + (cOut || 0)) || 1;
  const cachePct = hasTok && Number.isFinite(cCache) ? Math.round((cCache / cIn) * 100) : null;

  el.innerHTML = `
    <div class="insp-header">
      <div>
        <div class="insp-breadcrumb"><span>${h(m.host)}</span><span>/</span><span>${h(m.name)}</span></div>
        <div class="insp-title-row">
          <span class="role-avatar">${h(r.glyph)}</span>
          <span class="insp-title mono">${h(r.name)}</span>
          <span class="status-label ${h(r.state)}"><span class="dot"></span>${h(statusZh(r.state))}</span>
        </div>
      </div>
      <button class="insp-close" type="button" id="close-insp" aria-label="关闭检查器">✕</button>
    </div>
    <div class="insp-model-bar">
      <span>${h(r.modelStr)}</span>
      <span class="verified-chip">${r.verified ? '已验证' : '已请求'}</span>
    </div>
    <div class="insp-kpis">
      <div class="insp-kpi-box" title="${h(r.rateTitle || '')}"><div class="lbl">TPS</div><div class="val">${r.tps !== null ? r.tps.toFixed(1) : '未知'}</div><div class="sub">tok/s</div></div>
      <div class="insp-kpi-box" title="${h(r.costTitle || '')}"><div class="lbl">Est. Cost</div><div class="val">${fmtUsd(r.cost)}</div><div class="sub">${r.costPartial ? '部分' : r.cost !== null ? '全量' : '未知'}</div></div>
      <div class="insp-kpi-box"><div class="lbl">Tasks</div><div class="val">${r.tasksDone}/${r.tasksTotal}</div><div class="sub">${h(r.stage)}</div></div>
    </div>
    ${(() => {
      const dp = oss4Dream?.peers?.[r.name];
      if (!dp) return '';
      const [stLabel, stCls] = DREAM_STATUS_MAP[dp.status] || [dp.status || '未知', 'idle'];
      return `<div class="dream-inline-status">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <span class="status-label ${h(stCls)}" style="padding:1px 7px;font-size:10px"><span class="dot"></span>✦ ${h(stLabel)}</span>
          <button class="mini-btn primary" type="button" style="height:20px;font-size:10px" data-open-dream="${h(r.name)}">打开 Dream 实时视图</button>
        </div>
        <div class="mono" style="font-size:11px;color:#e0f2fe;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${h(dp.current_action || '')}">${h(dp.current_action || '等待调度')}</div>
      </div>`;
    })()}
    ${hasTok ? `<div class="token-bar-section">
      <div class="token-bar-head"><span>令牌分布</span><span class="mono">${cachePct !== null ? '缓存命中 ' + cachePct + '%' : '令牌统计'}</span></div>
      <div class="stacked-bar">
        <div class="sb-seg" style="width:${((cCache || 0) / totalVis * 100).toFixed(1)}%;background:#58c29a"></div>
        <div class="sb-seg" style="width:${(freshIn / totalVis * 100).toFixed(1)}%;background:#38bdf8"></div>
        <div class="sb-seg" style="width:${((cOut || 0) / totalVis * 100).toFixed(1)}%;background:#8e99ad"></div>
      </div>
      <div class="token-legend">
        <div class="tl-item"><span class="tl-left"><span class="tl-dot" style="background:#38bdf8"></span>输入</span><span class="tl-val">${fmtTok(cIn)}</span></div>
        <div class="tl-item"><span class="tl-left"><span class="tl-dot" style="background:#58c29a"></span>缓存读取</span><span class="tl-val">${fmtTok(cCache)}</span></div>
        <div class="tl-item"><span class="tl-left"><span class="tl-dot" style="background:#8e99ad"></span>输出</span><span class="tl-val">${fmtTok(cOut)}</span></div>
        <div class="tl-item"><span class="tl-left"><span class="tl-dot" style="background:#525c6e"></span>其中推理</span><span class="tl-val">${fmtTok(cReason)}</span></div>
      </div>
    </div>` : ''}
    <div class="insp-tabs">
      <button class="insp-tab ${ui.inspectorTab === 'tasks' ? 'active' : ''}" type="button" data-insp-tab="tasks">任务 (${r.tasks.length})</button>
      <button class="insp-tab ${ui.inspectorTab === 'calls' ? 'active' : ''}" type="button" data-insp-tab="calls">回执 (${r.calls.length})</button>
      <button class="insp-tab ${ui.inspectorTab === 'summary' ? 'active' : ''}" type="button" data-insp-tab="summary">摘要</button>
    </div>
    <div class="insp-scroll">
      ${ui.inspectorTab === 'tasks'
        ? (r.tasks.length ? r.tasks.slice(0, 40).map(t => taskCardMarkup(t, allTasks)).join('') : '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12px">暂无任务记录</div>')
        : ui.inspectorTab === 'calls'
          ? (r.calls.length ? r.calls.slice(0, 30).map(cl => {
              const rate = runtimeCallRate(cl);
              const u = cl.attribution?.tokens;
              const isLive = !cl.finished_at && Boolean(cl.observed_at);
              return `<div class="task-item">
                <div class="task-item-top"><span class="mono" style="font-size:11.5px">${h(cl.verified_model || cl.requested_model || 'call')}${cl.group_id ? ` <span class="group-tag">${h(cl.group_id)}</span>` : ''}${isLive ? ' <span class="task-stage-tag">实时</span>' : ''}</span><span class="mono" style="font-size:11px;color:var(--text-secondary)">${Number.isFinite(rate) ? rate.toFixed(1) + ' tok/s' : 'TPS 未知'}</span></div>
                <div class="task-meta-row"><span>${h(shortTime(cl.finished_at || cl.observed_at || cl.started_at))}</span><span>·</span><span>${Number.isFinite(cl.estimated_usd) ? fmtUsdExact(cl.estimated_usd) : '费用未知'}</span></div>
                ${u ? `<div class="task-meta-row" style="margin-top:3px"><span>入 ${fmtTok(u.input_tokens)}</span><span>·</span><span>缓 ${fmtTok(u.cached_input_tokens)}</span><span>·</span><span>出 ${fmtTok(u.output_tokens)}</span></div>` : ''}
                ${liveMode ? `<div class="task-actions"><button class="mini-btn" type="button" data-tech-call="${cl.uiIndex}">调用详情</button></div>` : ''}
              </div>`;
            }).join('') : '<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12px">暂无逐次调用回执</div>')
          : `<div class="criterion-box">${h(r.roleLabel)} · ${h(r.liveTask)}</div>
             <div class="task-item">
               <div class="task-meta-row" style="margin-top:0;justify-content:space-between"><span>精确估算</span><span>${fmtUsdExact(r.cost)}</span></div>
               <div class="task-meta-row" style="justify-content:space-between"><span>协议与运行</span><span>${h(m.protocol)} · ${h(m.runId)}</span></div>
               <div class="task-meta-row" style="justify-content:space-between"><span>来源状态</span>${connectionBadge(m)}</div>
             </div>`}
    </div>`;
}

function taskCardMarkup(t, allTasks) {
  const assign = liveMode ? runtimeAssignment(t, allTasks) : null;
  const preview = assign ? assignmentPreview(assign.text) : null;
  const cb = liveMode ? callbackSummary(t, allTasks) : null;
  const tid = liveMode ? runtimeIdentity('task', t, allTasks) : t.id;
  const machine = liveMode ? getMachines().find(m => m.sourceId === t.cluster_id) : null;
  const displayState = runtimeExecutionState(t.state, machine?.connection);
  const st = displayState === 'working' ? 'running' : displayState;
  const key = String(tid || t.uiIndex || t.name || '');
  const expanded = ui.expandedTasks.has(key);
  const fullPreview = preview ? (preview.text + (preview.more ? '…' : '')) : (t.description || '');
  const snippet = fullPreview ? fullPreview.replace(/\s+/g, ' ').trim() : '';
  return `<div class="task-item collapsible ${expanded ? 'expanded' : ''}" data-toggle-task="${h(key)}" aria-expanded="${expanded ? 'true' : 'false'}">
    <div class="task-item-top">
      <div class="task-title-left">
        <span class="task-chevron" aria-hidden="true">▸</span>
        <span class="task-item-title" title="${h(t.name)}">${h(t.name)}</span>
      </div>
      <span class="status-label ${h(st)}" style="padding:2px 7px;font-size:10.5px;flex-shrink:0"><span class="dot"></span>${h(statusZh(displayState))}</span>
    </div>
    <div class="task-meta-row">
      ${t.group_id ? `<span class="group-tag">${h(t.group_id)}</span>` : ''}
      ${t.stage ? `<span class="task-stage-tag">${h(t.stage)}</span>` : ''}
      ${displayState === 'unconfirmed' ? `<span>上次：${h(statusZh(t.state))}</span>` : ''}
      <span>${h(t.source_peer || t.owner || '')}</span>
      ${t.updated_at ? `<span>·</span><span>${h(shortTime(t.updated_at))}</span>` : ''}
      ${snippet ? `<span class="task-snippet-sep">·</span><span class="task-snippet">${h(snippet)}</span>` : ''}
    </div>
    <div class="task-expand-body">
      ${cb ? `<div class="task-meta-row" style="margin-top:0;margin-bottom:6px"><span>回调: ${h(cb)}</span></div>` : ''}
      ${fullPreview ? `<div class="task-preview">${h(fullPreview)}</div>` : '<div class="task-preview" style="color:var(--text-muted)">暂无附加说明</div>'}
      <div class="task-actions">
        ${assign ? `<button class="mini-btn primary" type="button" data-tech-assignment="${t.uiIndex}">查看派单</button>` : ''}
        ${liveMode && t.uiIndex !== undefined ? `<button class="mini-btn" type="button" data-tech-task="${t.uiIndex}">技术详情</button>` : ''}
        ${tid ? `<button class="mini-btn" type="button" data-copy-id="${h(tid)}">复制 ID</button>` : ''}
      </div>
    </div>
  </div>`;
}

/* ================= CAMERA & RENDER ================= */
const canvasArea = $('#topology-view');
const canvasWorld = $('#canvas-world');
const zoomValEl = $('#zoom-val');
let lastZoomText = '';
let transformRaf = 0;
let renderRaf = 0;
let cachedCanvasRect = null;
let interactingTimer = null;
let dragOrigin = null;
let dockDrag = null;
let dockDragRaf = 0;
let groupBarDrag = null;
let suppressGroupClickUntil = 0;

function syncZoneActive() {
  $('#stage-rail').classList.toggle('zone-active', ui.activeZone === 'rail');
  $('#telemetry-dock').classList.toggle('zone-active', ui.activeZone === 'dock');
  $('#inspector').classList.toggle('zone-active', ui.activeZone === 'inspector');
}

function markCanvasInteracting(transient = true) {
  canvasArea.classList.add('canvas-interacting');
  clearTimeout(interactingTimer);
  interactingTimer = null;
  if (transient) {
    interactingTimer = setTimeout(() => {
      interactingTimer = null;
      cachedCanvasRect = null;
      if (!dragOrigin) canvasArea.classList.remove('canvas-interacting');
    }, 140);
  }
}

function endCanvasInteracting() {
  clearTimeout(interactingTimer);
  interactingTimer = null;
  cachedCanvasRect = null;
  canvasArea.classList.remove('canvas-interacting');
}

function applyTransformNow() {
  transformRaf = 0;
  canvasWorld.style.transform = `translate3d(${ui.cam.x}px, ${ui.cam.y}px, 0) scale(${ui.cam.scale})`;
  const pct = Math.round(ui.cam.scale * 100) + '%';
  if (pct !== lastZoomText) {
    lastZoomText = pct;
    zoomValEl.textContent = pct;
  }
  if (ui.openQuotaKey) positionQuotaPopover();
}

function scheduleTransform() {
  if (!transformRaf) transformRaf = requestAnimationFrame(applyTransformNow);
}

function applyTransform() {
  if (transformRaf) { cancelAnimationFrame(transformRaf); transformRaf = 0; }
  applyTransformNow();
}

function fitCanvas() {
  const rect = canvasArea.getBoundingClientRect();
  cachedCanvasRect = rect;
  if (!rect.width || !rect.height) return;
  let safeLeft = 24, safeRight = rect.width - 24;
  let safeTop = 48, safeBottom = rect.height - 20;

  const dock = $('#telemetry-dock');
  if (dock && !ui.dockCollapsed && !dock.classList.contains('collapsed')) {
    const dr = dock.getBoundingClientRect();
    if (dr.width > 0 && dr.height > 0) {
      const dTop = dr.top - rect.top, dBottom = dr.bottom - rect.top;
      const dLeft = dr.left - rect.left, dRight = dr.right - rect.left;
      const cands = [
        {x0: safeLeft, x1: safeRight, y0: safeTop, y1: dTop - 14, bias: 1.08},
        {x0: safeLeft, x1: safeRight, y0: dBottom + 14, y1: safeBottom, bias: 1.0},
        {x0: dRight + 16, x1: safeRight, y0: safeTop, y1: safeBottom, bias: 0.96},
        {x0: safeLeft, x1: dLeft - 16, y0: safeTop, y1: safeBottom, bias: 0.96},
      ].filter(c => (c.x1 - c.x0) >= 180 && (c.y1 - c.y0) >= 140);
      if (cands.length) {
        let best = cands[0], bestScore = -1;
        for (const c of cands) {
          const s = Math.min((c.x1 - c.x0) / ui.bounds.width, (c.y1 - c.y0) / ui.bounds.height) * c.bias;
          if (s > bestScore) { bestScore = s; best = c; }
        }
        safeLeft = best.x0;
        safeRight = best.x1;
        safeTop = best.y0;
        safeBottom = best.y1;
      }
    }
  }

  const availW = Math.max(120, safeRight - safeLeft);
  const availH = Math.max(120, safeBottom - safeTop);
  const scale = Math.max(0.32, Math.min(1.02, Math.min(availW / ui.bounds.width, availH / ui.bounds.height)));
  ui.cam.scale = scale;
  ui.cam.x = safeLeft + (availW - ui.bounds.width * scale) / 2;
  ui.cam.y = safeTop + (availH - ui.bounds.height * scale) / 2;
  applyTransform();
}

function renderAll(shouldFit = false) {
  cachedCanvasRect = null;
  const dock = $('#telemetry-dock');
  const insp = $('#inspector');
  const wasCollapsed = dock.classList.contains('collapsed');
  const wasWide = dock.classList.contains('wide');
  const wasInspCollapsed = insp.classList.contains('collapsed');

  const machines = getMachines();
  ensureSelection(machines);
  renderTopbar(machines);
  renderStageRail(machines);

  $('#topology-view').hidden = ui.view !== 'topology';
  $('#dag-view').hidden = ui.view !== 'dag';
  $('#traces-view').hidden = ui.view !== 'traces';
  if ($('#dream-view')) $('#dream-view').hidden = ui.view !== 'dream';
  if (ui.view === 'topology') renderTopology(machines);
  else if (ui.view === 'dag') renderDagView(machines);
  else if (ui.view === 'dream') renderDreamView(machines);
  else renderTracesView(machines);
  renderQuotaPopover(machines);

  renderInspector(machines);

  $('#toggle-inspector').classList.toggle('active', ui.inspectorOpen);
  $('#toggle-telemetry').classList.toggle('active', !ui.dockCollapsed);
  dock.classList.toggle('collapsed', ui.dockCollapsed);
  dock.classList.toggle('wide', ui.dockWide);
  $('#telemetry-fab').hidden = !ui.dockCollapsed;
  syncZoneActive();
  $$('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === ui.view));

  const dockNeedsLayout = !ui.dockCollapsed && (wasCollapsed || wasWide !== ui.dockWide || !ui.dockPos);
  const inspChanged = wasInspCollapsed !== !ui.inspectorOpen;
  if (!dockNeedsLayout) {
    renderTelemetryDock(machines);
  }

  cancelAnimationFrame(renderRaf);
  if (dockNeedsLayout || (shouldFit && ui.view === 'topology') || inspChanged) {
    renderRaf = requestAnimationFrame(() => {
      renderRaf = 0;
      if (!ui.dockCollapsed) {
        positionFloatingDock();
        if (dockNeedsLayout) renderTelemetryDock(machines);
      }
      if (ui.view === 'topology' && (shouldFit || dockNeedsLayout || inspChanged)) fitCanvas();
    });
  } else {
    renderRaf = 0;
  }
}

/* ================= UNIFIED CROSS-PANEL FOCUS ================= */
function syncInspectorToMachine(machines, key, preferOverview = false) {
  if (key === 'all') return;
  const m = machines.find(x => x.key === key);
  if (!m) return;
  if (preferOverview) {
    ui.selectedType = 'cluster';
    ui.selectedId = key;
    return;
  }
  const curOwner = ui.selectedType === 'cluster' ? ui.selectedId
    : ui.selectedType === 'agent' ? machines.find(x => x.roles.some(r => r.id === ui.selectedId))?.key
    : String(ui.selectedId || '').split(':')[0];
  if (curOwner !== key) {
    const primary = m.roles.find(r => r.state === 'running') || m.roles[0];
    if (primary) { ui.selectedType = 'agent'; ui.selectedId = primary.id; }
    else { ui.selectedType = 'cluster'; ui.selectedId = key; }
  }
}

function clearFocus({zone = 'canvas', shouldFit = false, clearSelection = true} = {}) {
  const machines = getMachines();
  const wasSingle = ui.scope !== 'all';
  ui.scope = 'all';
  ui.dockMachine = machines.length > 1 ? 'all' : (machines[0]?.key || null);
  ui.dockPeer = 'all';
  if (clearSelection) {
    ui.selectedType = null;
    ui.selectedId = null;
  }
  ui.activeZone = zone;
  renderAll(shouldFit || wasSingle);
}

function clearSelectionOnly(zone = 'canvas') {
  const machines = getMachines();
  ui.selectedType = null;
  ui.selectedId = null;
  if (ui.scope === 'all' && machines.length > 1) {
    ui.dockMachine = 'all';
    ui.dockPeer = 'all';
  }
  ui.activeZone = zone;
  renderAll();
}

function focusMachine(key, {syncScope = false, preferOverview = false, zone = 'canvas', shouldFit = false, toggle = false} = {}) {
  const machines = getMachines();
  if (toggle && key !== 'all' && machines.length > 1 && focusedMachineKey(machines) === key) {
    clearFocus({zone, shouldFit});
    return;
  }
  ui.activeZone = zone;
  ui.dockMachine = key;
  ui.dockPeer = 'all';
  if (syncScope) ui.scope = key;
  syncInspectorToMachine(machines, key, preferOverview);
  renderAll(shouldFit);
}

/* ================= COMMAND PALETTE & TECH MODAL ================= */
function openCmd() { $('#cmd-modal').hidden = false; $('#cmd-input').value = ''; $('#cmd-input').focus(); renderCmdResults(''); }
function closeCmd() { $('#cmd-modal').hidden = true; }
function renderCmdResults(q) {
  const query = q.trim().toLowerCase(), items = [];
  for (const m of getMachines()) {
    if (!query || m.name.toLowerCase().includes(query) || m.host.toLowerCase().includes(query)) {
      items.push({type: 'cluster', id: m.key, title: `${m.name} (${m.host})`, sub: `${m.currentStage} · ${m.tasksDone}/${m.tasksTotal} 任务 · ${fmtUsd(m.cost)}`, tag: 'HOST'});
    }
    for (const r of m.roles) {
      if (!query || r.name.toLowerCase().includes(query) || r.liveTask.toLowerCase().includes(query) || r.roleLabel.toLowerCase().includes(query)) {
        items.push({type: 'agent', id: r.id, title: `${r.name} · ${r.roleLabel}`, sub: `${m.name} · ${r.liveTask}`, tag: r.stage});
      }
    }
    for (const st of m.stages) {
      if (!query || st.id.toLowerCase().includes(query) || st.name.toLowerCase().includes(query)) {
        items.push({type: 'stage', id: `${m.key}:${st.id}`, title: `${st.id} · ${st.name}`, sub: `${m.name} · ${gateZh(st.status)}`, tag: 'STAGE'});
      }
    }
  }
  $('#cmd-results').innerHTML = items.slice(0, 14).map((it, i) => `<button class="cmd-item ${i === 0 ? 'active' : ''}" type="button" data-cmd-type="${h(it.type)}" data-cmd-id="${h(it.id)}">
    <div style="min-width:0"><div style="font-size:12.5px;font-weight:500">${h(it.title)}</div><div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:400px">${h(it.sub)}</div></div>
    <span class="proto-badge">${h(it.tag)}</span>
  </button>`).join('') || '<div style="padding:20px;text-align:center;color:var(--text-muted)">未找到匹配项</div>';
}

function openTechModal(kind, item, title, meta = '') {
  $('#tech-title').textContent = title;
  $('#tech-meta').textContent = meta;
  $('#tech-body').innerHTML = runtimeTechnicalMarkup(kind, item, fleet);
  const pre = $('#tech-body').querySelector('pre');
  $('#copy-tech').hidden = !pre;
  $('#tech-modal').hidden = false;
}

/* ================= EVENTS ================= */
document.addEventListener('dblclick', e => {
  if (e.target.closest('[data-quota-ring], [data-open-alert], [data-group-filter], [data-group-scroll], .cluster-group-bar-wrap')) return;
  const hdr = e.target.closest('[data-focus-cluster]');
  if (!hdr) return;
  setHoverAgent(null);
  const key = hdr.dataset.focusCluster;
  if (ui.scope === key) {
    clearFocus({zone: 'canvas', shouldFit: true});
    showToast('已返回全部集群');
  } else {
    focusMachine(key, {syncScope: true, preferOverview: false, zone: 'canvas', shouldFit: true});
    showToast('已进入单机聚焦视图');
  }
});

document.addEventListener('click', e => {
  const quotaRing = e.target.closest('[data-quota-ring]');
  if (quotaRing) {
    const key = quotaRing.dataset.quotaRing;
    ui.openQuotaKey = ui.openQuotaKey === key ? null : key;
    updateQuotaRingButtons();
    renderQuotaPopover(getMachines());
    return;
  }
  if (e.target.closest('#close-quota-popover')) {
    ui.openQuotaKey = null;
    updateQuotaRingButtons();
    renderQuotaPopover(getMachines());
    return;
  }
  if (ui.openQuotaKey && !e.target.closest('#quota-popover')) {
    ui.openQuotaKey = null;
    updateQuotaRingButtons();
    renderQuotaPopover(getMachines());
  }

  const openAlert = e.target.closest('[data-open-alert]');
  if (openAlert) {
    const key = openAlert.dataset.openAlert;
    const m = getMachines().find(x => x.key === key);
    const first = m?.alertItems?.[0];
    setHoverAgent(null);
    ui.dockMachine = key;
    ui.dockPeer = 'all';
    ui.inspectorOpen = true;
    ui.activeZone = 'inspector';
    if (first?.kind === 'stage') {
      ui.selectedType = 'stage';
      ui.selectedId = first.id;
    } else if (first?.kind === 'agent') {
      ui.selectedType = 'agent';
      ui.selectedId = first.id;
    } else {
      ui.selectedType = 'cluster';
      ui.selectedId = key;
    }
    renderAll();
    return;
  }

  const scopeBtn = e.target.closest('[data-scope]');
  if (scopeBtn) {
    setHoverAgent(null);
    const key = scopeBtn.dataset.scope;
    if (key === 'all' || (ui.scope === key && getMachines().length > 1)) {
      clearFocus({zone: 'canvas', shouldFit: true});
    } else {
      focusMachine(key, {syncScope: true, zone: 'canvas', shouldFit: true});
    }
    return;
  }

  const enterScope = e.target.closest('[data-enter-scope]');
  if (enterScope) {
    setHoverAgent(null);
    const key = enterScope.dataset.enterScope;
    if (ui.scope === key) clearFocus({zone: 'canvas', shouldFit: true});
    else { ui.scope = key; ui.dockMachine = key; ui.activeZone = 'canvas'; renderAll(true); }
    return;
  }

  const jumpDag = e.target.closest('[data-jump-dag]');
  if (jumpDag) { setHoverAgent(null); ui.dockMachine = jumpDag.dataset.jumpDag; ui.view = 'dag'; ui.activeZone = 'canvas'; renderAll(); return; }

  const groupScrollBtn = e.target.closest('[data-group-scroll]');
  if (groupScrollBtn) {
    const [mKey, dirStr] = String(groupScrollBtn.dataset.groupScroll || '').split(':');
    const dir = Number(dirStr);
    const wrap = groupScrollBtn.closest('.cluster-group-bar-wrap');
    const bar = wrap?.querySelector('.cluster-group-bar');
    if (bar && dir) {
      const step = Math.max(160, Math.round(bar.clientWidth * 0.45));
      const maxScroll = Math.max(0, bar.scrollWidth - bar.clientWidth);
      const target = Math.max(0, Math.min(maxScroll, bar.scrollLeft + dir * step));
      ui.groupBarScroll[mKey] = target;
      bar.scrollTo({left: target, behavior: 'smooth'});
      syncGroupBarOverflow(wrap);
    }
    return;
  }

  const groupFilterBtn = e.target.closest('[data-group-filter]');
  if (groupFilterBtn) {
    if (performance.now() < suppressGroupClickUntil) return;
    const [mKey, gId] = String(groupFilterBtn.dataset.groupFilter || '').split(':');
    if (mKey && gId) {
      const fromInspector = Boolean(e.target.closest('#inspector'));
      ui.groupFilter[mKey] = gId;
      ui.dockMachine = mKey;
      ui.activeZone = fromInspector ? 'inspector' : 'canvas';
      setHoverAgent(null);
      invalidateMachines();
      renderAll(false);
      if (fromInspector) {
        const bar = $(`#clusters-layer [data-group-bar="${CSS.escape(mKey)}"]`);
        const wrap = bar?.closest('.cluster-group-bar-wrap');
        const pill = bar?.querySelector(`[data-group-filter="${CSS.escape(`${mKey}:${gId}`)}"]`);
        if (bar && pill) {
          const left = pill.offsetLeft - 16;
          const right = pill.offsetLeft + pill.offsetWidth + 16;
          if (left < bar.scrollLeft) bar.scrollLeft = Math.max(0, left);
          else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = Math.max(0, right - bar.clientWidth);
          ui.groupBarScroll[mKey] = bar.scrollLeft;
          syncGroupBarOverflow(wrap);
        }
      }
    }
    return;
  }

  const hdr = e.target.closest('[data-focus-cluster]');
  if (hdr) { setHoverAgent(null); ui.inspectorOpen = true; focusMachine(hdr.dataset.focusCluster, {preferOverview: true, zone: 'canvas', toggle: true}); return; }

  const dockMac = e.target.closest('[data-dock-machine]');
  if (dockMac) {
    setHoverAgent(null);
    const key = dockMac.dataset.dockMachine;
    if (key === 'all') { clearFocus({zone: 'dock'}); return; }
    const syncScope = ui.scope !== 'all' && ui.scope !== key;
    focusMachine(key, {syncScope, zone: 'dock', shouldFit: syncScope, toggle: true});
    return;
  }

  const stageEl = e.target.closest('[data-stage]');
  if (stageEl) {
    setHoverAgent(null);
    const stageKey = stageEl.dataset.stage;
    const zone = e.target.closest('#stage-rail') ? 'rail' : 'canvas';
    if (ui.selectedType === 'stage' && ui.selectedId === stageKey) {
      clearSelectionOnly(zone);
      return;
    }
    ui.selectedType = 'stage';
    ui.selectedId = stageKey;
    ui.dockMachine = stageKey.split(':')[0];
    ui.activeZone = zone;
    ui.inspectorOpen = true;
    renderAll();
    return;
  }

  const railMac = e.target.closest('[data-rail-machine]');
  if (railMac) {
    setHoverAgent(null);
    const key = railMac.dataset.railMachine;
    const syncScope = ui.scope !== 'all' && ui.scope !== key;
    ui.inspectorOpen = true;
    focusMachine(key, {syncScope, preferOverview: true, zone: 'rail', shouldFit: syncScope, toggle: true});
    return;
  }

  const viewBtn = e.target.closest('[data-view]');
  if (viewBtn) { setHoverAgent(null); ui.view = viewBtn.dataset.view; ui.activeZone = 'canvas'; renderAll(ui.view === 'topology'); return; }

  const openDream = e.target.closest('[data-open-dream]');
  if (openDream) { setHoverAgent(null); dreamFilter = openDream.dataset.openDream || 'all'; ui.view = 'dream'; ui.activeZone = 'canvas'; renderAll(false); return; }

  const dreamFiltBtn = e.target.closest('[data-dream-filter]');
  if (dreamFiltBtn) { dreamFilter = dreamFiltBtn.dataset.dreamFilter || 'all'; renderDreamView(getMachines()); return; }

  const dagCl = e.target.closest('[data-dag-cluster]');
  if (dagCl) { focusMachine(dagCl.dataset.dagCluster, {syncScope: ui.scope !== 'all', zone: 'canvas'}); return; }

  const layerBtn = e.target.closest('[data-layer]');
  if (layerBtn) {
    const k = layerBtn.dataset.layer;
    ui.layers[k] = !ui.layers[k];
    layerBtn.classList.toggle('on', ui.layers[k]);
    renderTopologyEdges(computeTopology(getMachines()).edges);
    return;
  }

  const seriesToggle = e.target.closest('[data-series-toggle]');
  if (seriesToggle) {
    const key = seriesToggle.dataset.seriesToggle;
    if (ui.hiddenChartSeries.has(key)) ui.hiddenChartSeries.delete(key);
    else {
      ui.hiddenChartSeries.add(key);
      if (ui.selectedChartSeries === key) ui.selectedChartSeries = null;
    }
    ui.activeZone = 'dock';
    syncZoneActive();
    renderTelemetryDock(getMachines());
    return;
  }

  const chartSeries = e.target.closest('[data-chart-series]');
  if (chartSeries && chartSeries.dataset.chartSeries) {
    const key = chartSeries.dataset.chartSeries;
    ui.selectedChartSeries = ui.selectedChartSeries === key ? null : key;
    ui.activeZone = 'dock';
    syncZoneActive();
    renderTelemetryDock(getMachines());
    return;
  }

  const chartBg = e.target.closest('[data-chart-bg]');
  if (chartBg && ui.selectedChartSeries) {
    ui.selectedChartSeries = null;
    ui.activeZone = 'dock';
    syncZoneActive();
    renderTelemetryDock(getMachines());
    return;
  }

  const peerBtn = e.target.closest('[data-peer-filter]');
  if (peerBtn) {
    ui.dockPeer = peerBtn.dataset.peerFilter;
    ui.activeZone = 'dock';
    syncZoneActive();
    const m = getMachines().find(x => x.key === ui.dockMachine);
    if (m && ui.dockPeer !== 'all' && ui.dockPeer !== 'agents') {
      const target = m.roles.find(r => r.peer === ui.dockPeer);
      if (target) { ui.selectedType = 'agent'; ui.selectedId = target.id; ui.inspectorOpen = true; renderAll(); return; }
    }
    renderTelemetryDock(getMachines());
    return;
  }

  const rangeBtn = e.target.closest('[data-range]');
  if (rangeBtn) { ui.dockRange = rangeBtn.dataset.range; ui.activeZone = 'dock'; syncZoneActive(); renderTelemetryDock(getMachines()); return; }

  const edgeEl = e.target.closest('[data-edge]');
  if (edgeEl) {
    const edgeKey = edgeEl.dataset.edge;
    if (ui.selectedType === 'edge' && ui.selectedId === edgeKey) {
      clearSelectionOnly('canvas');
      return;
    }
    ui.selectedType = 'edge';
    ui.selectedId = edgeKey;
    ui.dockMachine = edgeKey.split(':')[0];
    ui.activeZone = 'canvas';
    ui.inspectorOpen = true;
    renderAll();
    return;
  }

  const agentEl = e.target.closest('[data-agent]');
  if (agentEl && agentEl.dataset.agent) {
    const machines = getMachines();
    const role = machines.flatMap(m => m.roles).find(r => r.id === agentEl.dataset.agent);
    if (role) {
      const zone = e.target.closest('#inspector') ? 'inspector' : 'canvas';
      if (ui.selectedType === 'agent' && ui.selectedId === role.id) {
        clearSelectionOnly(zone);
        return;
      }
      ui.selectedType = 'agent';
      ui.selectedId = role.id;
      ui.dockMachine = role.machineKey;
      if (ui.dockPeer !== 'all' && ui.dockPeer !== 'agents') ui.dockPeer = role.peer;
      ui.activeZone = zone;
      ui.inspectorOpen = true;
      renderAll();
    }
    return;
  }

  const tabBtn = e.target.closest('[data-insp-tab]');
  if (tabBtn) { ui.inspectorTab = tabBtn.dataset.inspTab; ui.activeZone = 'inspector'; syncZoneActive(); renderInspector(getMachines()); return; }

  const copyId = e.target.closest('[data-copy-id]');
  if (copyId) {
    navigator.clipboard?.writeText(copyId.dataset.copyId).then(() => showToast('已复制 ID ' + copyId.dataset.copyId.slice(0, 8) + '…')).catch(() => showToast('复制失败'));
    return;
  }

  const techAssign = e.target.closest('[data-tech-assignment]');
  if (techAssign) {
    const t = fleet.tasks.find(x => x.uiIndex === Number(techAssign.dataset.techAssignment));
    if (t) openTechModal('assignment', t, '原始派单指令', `${t.owner} · ${t.stage || ''}`);
    return;
  }
  const techTask = e.target.closest('[data-tech-task]');
  if (techTask) {
    const t = fleet.tasks.find(x => x.uiIndex === Number(techTask.dataset.techTask));
    if (t) openTechModal('task', t, t.name || '任务技术详情', t.owner);
    return;
  }
  const techCall = e.target.closest('[data-tech-call]');
  if (techCall) {
    const c = fleet.calls.find(x => x.uiIndex === Number(techCall.dataset.techCall));
    if (c) openTechModal('call', c, '调用技术详情', c.peer);
    return;
  }
  const techStage = e.target.closest('[data-tech-stage]');
  if (techStage) {
    const [mKey, stId] = techStage.dataset.techStage.split(':');
    const st = getMachines().find(x => x.key === mKey)?.stages.find(s => s.id === stId);
    if (st) openTechModal('stage', st, `${st.id} ${st.name}`, '阶段技术详情');
    return;
  }

  const toggleTask = e.target.closest('[data-toggle-task]');
  if (toggleTask) {
    const key = toggleTask.dataset.toggleTask;
    const expanded = !ui.expandedTasks.has(key);
    if (expanded) ui.expandedTasks.add(key);
    else ui.expandedTasks.delete(key);
    toggleTask.classList.toggle('expanded', expanded);
    toggleTask.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    ui.activeZone = 'inspector';
    syncZoneActive();
    return;
  }

  const cmdItem = e.target.closest('[data-cmd-id]');
  if (cmdItem) {
    const {cmdType, cmdId} = cmdItem.dataset;
    closeCmd();
    setHoverAgent(null);
    ui.inspectorOpen = true;
    if (cmdType === 'cluster') focusMachine(cmdId, {preferOverview: true, zone: 'canvas'});
    else if (cmdType === 'stage') { ui.selectedType = 'stage'; ui.selectedId = cmdId; ui.dockMachine = cmdId.split(':')[0]; renderAll(); }
    else {
      const role = getMachines().flatMap(m => m.roles).find(r => r.id === cmdId);
      if (role) { ui.selectedType = 'agent'; ui.selectedId = role.id; ui.dockMachine = role.machineKey; renderAll(); }
    }
    return;
  }

  if (e.target.closest('#close-insp') || e.target.closest('#toggle-inspector')) {
    setHoverAgent(null);
    ui.inspectorOpen = !ui.inspectorOpen;
    renderAll(ui.view === 'topology');
    setTimeout(() => {
      if (!ui.dockCollapsed) positionFloatingDock();
      if (ui.view === 'topology') fitCanvas();
    }, 210);
    return;
  }
  if (e.target.closest('#toggle-dock') || e.target.closest('#toggle-telemetry') || e.target.closest('#telemetry-fab')) {
    setHoverAgent(null);
    ui.dockCollapsed = !ui.dockCollapsed;
    if (!ui.dockCollapsed) ui.activeZone = 'dock';
    renderAll(ui.view === 'topology');
    return;
  }
  if (e.target.closest('#dock-size-toggle')) {
    setHoverAgent(null);
    ui.dockWide = !ui.dockWide;
    ui.activeZone = 'dock';
    renderAll(ui.view === 'topology');
    return;
  }
  if (e.target.closest('#open-cmd')) { setHoverAgent(null); openCmd(); return; }
  if (e.target.closest('#close-tech') || e.target === $('#tech-modal')) { $('#tech-modal').hidden = true; return; }
  if (e.target === $('#cmd-modal')) { closeCmd(); return; }
  if (e.target.closest('#copy-tech')) {
    const text = $('#tech-body').querySelector('pre')?.textContent || $('#tech-body').textContent;
    navigator.clipboard?.writeText(text).then(() => showToast('已复制正文')).catch(() => showToast('复制失败'));
    return;
  }
  if (e.target.closest('#zoom-in')) { ui.cam.scale = Math.min(1.8, ui.cam.scale * 1.15); applyTransform(); return; }
  if (e.target.closest('#zoom-out')) { ui.cam.scale = Math.max(0.35, ui.cam.scale / 1.15); applyTransform(); return; }
  if (e.target.closest('#zoom-fit')) {
    ui.dockUserDragged = false;
    try { localStorage.removeItem('agent-workbench-dock-pos'); } catch {}
    positionFloatingDock(null);
    fitCanvas();
    return;
  }
});

/* Group Bar Horizontal Scroll Sync & Drag */
const clustersLayer = $('#clusters-layer');
clustersLayer.addEventListener('scroll', e => {
  const bar = e.target;
  if (!bar.classList?.contains('cluster-group-bar')) return;
  const key = bar.dataset.groupBar;
  if (key) ui.groupBarScroll[key] = bar.scrollLeft;
  syncGroupBarOverflow(bar.closest('.cluster-group-bar-wrap'));
}, true);

clustersLayer.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.isPrimary === false) return;
  if (e.target.closest('.group-scroll-btn')) return;
  const bar = e.target.closest('.cluster-group-bar');
  if (!bar || bar.scrollWidth <= bar.clientWidth + 1) return;
  setHoverAgent(null);
  groupBarDrag = {
    id: e.pointerId,
    bar,
    wrap: bar.closest('.cluster-group-bar-wrap'),
    key: bar.dataset.groupBar,
    startX: e.clientX,
    origLeft: bar.scrollLeft,
    moved: false,
  };
});

/* Hover Focus Isolation (Class-only, Zero DOM Rebuild) */
canvasArea.addEventListener('pointerover', e => {
  const card = e.target.closest?.('[data-agent]');
  setHoverAgent(card ? card.dataset.agent : null);
});
canvasArea.addEventListener('pointerleave', () => setHoverAgent(null));
$('#telemetry-dock').addEventListener('pointerenter', () => setHoverAgent(null));
$('#telemetry-fab').addEventListener('pointerenter', () => setHoverAgent(null));
document.addEventListener('visibilitychange', () => { if (document.hidden) setHoverAgent(null); });

/* Canvas Pan & Pinch/Wheel Zoom */
function finishCanvasDrag() {
  if (!dragOrigin) return;
  dragOrigin = null;
  ui.activePointer = false;
  canvasArea.classList.remove('dragging');
  endCanvasInteracting();
  if (ui.deferredRefresh) { ui.deferredRefresh = false; applyRuntime(); }
}

function finishGroupBarDrag() {
  if (!groupBarDrag) return;
  const {bar, moved} = groupBarDrag;
  groupBarDrag = null;
  bar.classList.remove('dragging');
  if (moved) {
    suppressGroupClickUntil = performance.now() + 80;
    ui.activePointer = false;
    if (ui.deferredRefresh) { ui.deferredRefresh = false; applyRuntime(); }
  }
}

canvasArea.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.isPrimary === false) return;
  if (e.target.closest('.agent-node, .edge-badge, .edge-hit, .cluster-header, .cluster-group-bar, .cluster-group-bar-wrap, .group-scroll-btn, .quota-ring-btn, .quota-popover, .hud-top-left, .hud-bottom-right')) return;
  setHoverAgent(null);
  ui.activePointer = true;
  dragOrigin = {id: e.pointerId, x: e.clientX - ui.cam.x, y: e.clientY - ui.cam.y, startX: e.clientX, startY: e.clientY, moved: false};
});

window.addEventListener('pointermove', e => {
  if (groupBarDrag && e.pointerId === groupBarDrag.id) {
    const dx = e.clientX - groupBarDrag.startX;
    if (!groupBarDrag.moved && Math.abs(dx) > 4) {
      groupBarDrag.moved = true;
      ui.activePointer = true;
      groupBarDrag.bar.classList.add('dragging');
    }
    if (groupBarDrag.moved) {
      const scale = Math.max(0.4, ui.cam.scale);
      const nextLeft = Math.max(0, Math.min(groupBarDrag.bar.scrollWidth - groupBarDrag.bar.clientWidth, groupBarDrag.origLeft - dx / scale));
      groupBarDrag.bar.scrollLeft = nextLeft;
      if (groupBarDrag.key) ui.groupBarScroll[groupBarDrag.key] = nextLeft;
      syncGroupBarOverflow(groupBarDrag.wrap);
    }
    return;
  }
  if (!dragOrigin || e.pointerId !== dragOrigin.id) return;
  if (!dragOrigin.moved && Math.hypot(e.clientX - dragOrigin.startX, e.clientY - dragOrigin.startY) > 3) {
    dragOrigin.moved = true;
    canvasArea.classList.add('dragging');
    markCanvasInteracting(false);
  }
  if (dragOrigin.moved) {
    ui.cam.x = e.clientX - dragOrigin.x;
    ui.cam.y = e.clientY - dragOrigin.y;
    scheduleTransform();
  }
});

window.addEventListener('pointerup', e => {
  if (groupBarDrag && e.pointerId === groupBarDrag.id) finishGroupBarDrag();
  if (dragOrigin && e.pointerId === dragOrigin.id) finishCanvasDrag();
});
window.addEventListener('pointercancel', e => {
  if (groupBarDrag && e.pointerId === groupBarDrag.id) finishGroupBarDrag();
  if (dragOrigin && e.pointerId === dragOrigin.id) finishCanvasDrag();
});

canvasArea.addEventListener('wheel', e => {
  const groupWrap = e.target.closest('.cluster-group-bar-wrap');
  if (groupWrap && !e.ctrlKey && !e.metaKey) {
    const bar = groupWrap.querySelector('.cluster-group-bar');
    if (bar && bar.scrollWidth > bar.clientWidth + 1) {
      const scale = Math.max(0.4, ui.cam.scale);
      const dx = e.deltaX * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? bar.clientWidth : 1);
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? bar.clientHeight : 1);
      const primary = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
      if (primary) {
        const nextLeft = Math.max(0, Math.min(bar.scrollWidth - bar.clientWidth, bar.scrollLeft + primary / scale));
        bar.scrollLeft = nextLeft;
        if (bar.dataset.groupBar) ui.groupBarScroll[bar.dataset.groupBar] = nextLeft;
        syncGroupBarOverflow(groupWrap);
      }
      e.preventDefault();
      return;
    }
  }
  if (e.target.closest('#quota-popover') && !e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  setHoverAgent(null);
  markCanvasInteracting(true);
  const rect = cachedCanvasRect || (cachedCanvasRect = canvasArea.getBoundingClientRect());
  ui.cam = wheelCamera(
    ui.cam,
    {deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey || e.metaKey},
    {x: e.clientX - rect.left, y: e.clientY - rect.top, width: rect.width, height: rect.height},
  );
  scheduleTransform();
}, {passive: false});

document.addEventListener('wheel', e => {
  if (e.ctrlKey && e.cancelable && !e.defaultPrevented) e.preventDefault();
}, {passive: false});

/* Keyboard Shortcuts */
$('#cmd-input').addEventListener('input', e => renderCmdResults(e.target.value));
window.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#cmd-modal').hidden ? openCmd() : closeCmd(); }
  else if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); openCmd(); }
  else if (e.key === 'Escape') {
    if (!$('#cmd-modal').hidden || !$('#tech-modal').hidden) { closeCmd(); $('#tech-modal').hidden = true; }
    else if (ui.openQuotaKey) { ui.openQuotaKey = null; updateQuotaRingButtons(); renderQuotaPopover(getMachines()); }
    else if (ui.selectedChartSeries) { ui.selectedChartSeries = null; renderTelemetryDock(getMachines()); }
    else if (ui.selectedId || focusedMachineKey(getMachines())) { clearFocus({zone: 'canvas'}); }
  }
  else if (e.key.toLowerCase() === 'f' && document.activeElement.tagName !== 'INPUT') fitCanvas();
});

/* Floating Telemetry Window Drag */
try {
  const saved = JSON.parse(localStorage.getItem('agent-workbench-dock-pos') || 'null');
  if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
    ui.dockPos = saved;
    ui.dockUserDragged = true;
  }
} catch {}
const dockHandle = $('#dock-drag-handle');
dockHandle.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('button')) return;
  const dock = $('#telemetry-dock');
  const host = dock?.parentElement;
  if (!dock || !host) return;
  setHoverAgent(null);
  positionFloatingDock();
  const pad = 14;
  const maxX = Math.max(pad, host.clientWidth - dock.offsetWidth - pad);
  const maxY = Math.max(pad, host.clientHeight - dock.offsetHeight - pad);
  ui.activePointer = true;
  dockDrag = {
    id: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    origX: ui.dockPos.x,
    origY: ui.dockPos.y,
    curX: ui.dockPos.x,
    curY: ui.dockPos.y,
    pad,
    maxX,
    maxY,
  };
  dockHandle.setPointerCapture(e.pointerId);
  dock.classList.add('dragging');
  ui.activeZone = 'dock';
  syncZoneActive();
  e.preventDefault();
});
dockHandle.addEventListener('pointermove', e => {
  if (!dockDrag || dockDrag.id !== e.pointerId) return;
  const dx = e.clientX - dockDrag.startX;
  const dy = e.clientY - dockDrag.startY;
  dockDrag.curX = Math.max(dockDrag.pad, Math.min(dockDrag.maxX, dockDrag.origX + dx));
  dockDrag.curY = Math.max(dockDrag.pad, Math.min(dockDrag.maxY, dockDrag.origY + dy));
  if (!dockDragRaf) {
    dockDragRaf = requestAnimationFrame(() => {
      dockDragRaf = 0;
      if (!dockDrag) return;
      $('#telemetry-dock').style.transform = `translate3d(${dockDrag.curX - dockDrag.origX}px, ${dockDrag.curY - dockDrag.origY}px, 0)`;
    });
  }
});
const endDockDrag = () => {
  if (!dockDrag) return;
  cancelAnimationFrame(dockDragRaf);
  dockDragRaf = 0;
  const {curX, curY} = dockDrag;
  dockDrag = null;
  const dock = $('#telemetry-dock');
  dock.style.transform = '';
  dock.classList.remove('dragging');
  ui.activePointer = false;
  ui.dockUserDragged = true;
  positionFloatingDock({x: curX, y: curY});
  try { localStorage.setItem('agent-workbench-dock-pos', JSON.stringify(ui.dockPos)); } catch {}
  if (ui.deferredRefresh) { ui.deferredRefresh = false; applyRuntime(); }
};
dockHandle.addEventListener('pointerup', endDockDrag);
dockHandle.addEventListener('pointercancel', endDockDrag);

window.addEventListener('blur', () => {
  setHoverAgent(null);
  finishCanvasDrag();
  finishGroupBarDrag();
  endDockDrag();
});

let resizeRaf = 0;
window.addEventListener('resize', () => {
  cachedCanvasRect = null;
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    positionFloatingDock();
    positionQuotaPopover();
    if (!ui.dockCollapsed) renderTelemetryDock(getMachines());
    if (ui.view === 'topology') fitCanvas();
    else syncAllGroupBars();
  });
});

if (document.fonts?.ready) {
  document.fonts.ready.then(() => syncAllGroupBars()).catch(() => {});
}

/* ================= LIVE POLLING ================= */
let initialFitDone = false;
let hasAppliedOnce = false;

function snapshotChanged(key, snap) {
  if (snap === lastSnaps[key]) return false;
  const nextKey = snap ? JSON.stringify({...snap, at: null}) : null;
  const changed = nextKey !== lastKeys[key];
  lastKeys[key] = nextKey;
  lastSnaps[key] = snap;
  return changed;
}

function applyRuntime() {
  if (ui.activePointer) { ui.deferredRefresh = true; return; }
  const vSnap = obs.vasp?.snapshot || null;
  const aSnap = obs.altium?.snapshot || null;
  const eSnap = obs.envi?.snapshot || null;
  const tSnap = obs.tecplot?.snapshot || null;
  const oSnap = obs.oss4?.snapshot || null;
  const vSig = `${obs.vasp?.status || ''}:${obs.vasp?.error || ''}`;
  const aSig = `${obs.altium?.status || ''}:${obs.altium?.error || ''}`;
  const eSig = `${obs.envi?.status || ''}:${obs.envi?.error || ''}`;
  const tSig = `${obs.tecplot?.status || ''}:${obs.tecplot?.error || ''}`;
  const oSig = `${obs.oss4?.status || ''}:${obs.oss4?.error || ''}`;

  const c1 = snapshotChanged('vasp', vSnap);
  const c2 = snapshotChanged('altium', aSnap);
  const c3 = snapshotChanged('envi', eSnap);
  const c4 = snapshotChanged('tecplot', tSnap);
  const c5 = snapshotChanged('oss4', oSnap);
  const payloadChanged = c1 || c2 || c3 || c4 || c5;
  const statusChanged = vSig !== lastStatusSig.vasp || aSig !== lastStatusSig.altium || eSig !== lastStatusSig.envi || tSig !== lastStatusSig.tecplot || oSig !== lastStatusSig.oss4;
  lastStatusSig = {vasp: vSig, altium: aSig, envi: eSig, tecplot: tSig, oss4: oSig};

  if (!payloadChanged && !statusChanged && hasAppliedOnce) {
    fleet.snapshot = vSnap;
    fleet.altium = aSnap;
    fleet.envi = eSnap;
    fleet.tecplot = tSnap;
    fleet.oss4 = oSnap;
    if (cachedMachines) {
      const map = {vasp: obs.vasp, altium: obs.altium, envi: obs.envi, tecplot: obs.tecplot, oss4: obs.oss4};
      for (const m of cachedMachines) {
        const o = map[m.key];
        const s = o?.snapshot;
        if (s) {
          m.sourceTime = shortTime(s.at);
          m.nowMs = Date.parse(s.at) || Date.now();
        }
        if (o) {
          m.collectTime = shortTime(o.checked_at);
          m.connection = runtimeConnection(o);
        }
      }
    }
    const machines = getMachines();
    renderConnections(machines);
    if (!ui.dockCollapsed && ui.dockRange !== 'all') renderTelemetryDock(machines);
    return;
  }

  hasAppliedOnce = true;
  fleet = runtimeFleet(vSnap, workflowDef, aSnap, eSnap, tSnap, oSnap);
  invalidateMachines();
  const shouldFit = !initialFitDone && fleet.roles.length > 0;
  if (shouldFit) initialFitDone = true;

  const prevSel = `${ui.selectedType || ''}:${ui.selectedId || ''}:${ui.inspectorTab}`;
  const scroller = $('#inspector .insp-scroll');
  const prevScrollTop = scroller ? scroller.scrollTop : 0;

  renderAll(shouldFit);

  const nextSel = `${ui.selectedType || ''}:${ui.selectedId || ''}:${ui.inspectorTab}`;
  if (prevScrollTop > 0 && prevSel === nextSel) {
    const nextScroller = $('#inspector .insp-scroll');
    if (nextScroller) nextScroller.scrollTop = prevScrollTop;
  }
}

async function pollRuntime() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  const req = path => fetch(path, {cache: 'no-store', signal: controller.signal});
  try {
    const [v, a, en, tec, oss] = await Promise.all([
      vaspEnabled ? fetchRuntime(() => req('/api/runtime'), obs.vasp?.snapshot) : null,
      altiumEnabled ? fetchRuntime(() => req('/api/runtime/altium'), obs.altium.snapshot, undefined, altiumSchema) : null,
      enviEnabled ? fetchRuntime(() => req('/api/runtime/envi'), obs.envi.snapshot, undefined, enviSchema) : null,
      tecplotEnabled ? fetchRuntime(() => req('/api/runtime/tecplot'), obs.tecplot.snapshot, undefined, tecplotSchema) : null,
      oss4Enabled ? fetchRuntime(() => req('/api/runtime/oss4'), obs.oss4.snapshot, undefined, oss4Schema) : null,
    ]);
    if (vaspEnabled) obs.vasp = v;
    if (altiumEnabled) obs.altium = a;
    if (enviEnabled) obs.envi = en;
    if (tecplotEnabled) obs.tecplot = tec;
    if (oss4Enabled) obs.oss4 = oss;
    applyRuntime();
  } finally {
    clearTimeout(timer);
    pollTimer = setTimeout(pollRuntime, 5000);
  }
}

async function pollDream() {
  if (!oss4Enabled) return;
  try {
    const res = await fetch('/api/runtime/oss4/dream', {cache: 'no-store'});
    if (res.ok) {
      oss4Dream = await res.json();
      if (ui.view === 'dream') renderDreamView(getMachines());
      else if (ui.view === 'topology' && !ui.activePointer) renderTopology(getMachines());
      if (ui.inspectorOpen && ui.selectedType === 'agent' && ui.view !== 'dream') renderInspector(getMachines());
    }
  } catch {
  } finally {
    dreamPollTimer = setTimeout(pollDream, 2500);
  }
}

renderAll(true);
if (liveMode) {
  pollRuntime();
  if (oss4Enabled) pollDream();
}
})();
