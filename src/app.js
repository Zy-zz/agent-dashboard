import {fleetScenario,scopeSummary,roleHasIssue,summary,throughput,evidence,metricSeries} from './model.mjs';
import {layoutFleet,recentRoleCall,easeOut,blendCamera,blendLayout,zoomCameraAt,wheelCamera,edgeArrowMarker,roleEdgeRoute,rolePositionKey,readRolePositions,movedRolePosition,resetRolePositions,layoutManualRoles,movedRoleEdgeRoute} from './layout.mjs';
import {altiumSchema,altiumWorkflowStages,fetchRuntime,runtimeFleet,runtimeStatusMarkup,runtimeRoleMarkup,runtimeSummaryMarkup,workflowStages,workflowDiagram,workflowDetail,runtimeTechnicalMarkup,runtimeIdentity,runtimeChartSeries,runtimeChartChoices,runtimeChartTracks,runtimeChartPlot,runtimePointLabel,runtimeUsageStats,runtimeUsageReadout} from './runtime.mjs';

const $=id=>document.getElementById(id);
const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>'$'+n.toFixed(2);
const compact=n=>n>=1000?(n/1000).toFixed(1)+'k':String(n);
const shortStates={running:'运行中',waiting:'等待',completed:'已结束',blocked:'受阻',failed:'失败',error:'异常',queued:'待开始',submitted:'待验收',accepted:'已验收'};
const markers={accepted:'✓',submitted:'◌',running:'◔',blocked:'!',queued:'·'};
const liveMode=document.documentElement.dataset.runtimeMode==='live';
const altiumEnabled=document.documentElement.dataset.altium==='live';
let data=liveMode?runtimeFleet(null):fleetScenario();
const workflowDefinition=JSON.parse($('workflow-definition').textContent);
const workflowCompact=matchMedia('(max-width: 600px)');
let observation={status:liveMode?'loading':'demo',snapshot:null};
let altiumObservation=altiumEnabled?{status:'loading',snapshot:null}:null;
let fleetKey=null,altiumFleetKey=null,workflowMachine='vasp',workflowGraphMarkup='',workflowDetailMarkup='';
const workflowSelections={vasp:'P0',altium:'P9'};
let selected=null,showTasks=false,query='',rendering=false;
const positionsKey='agent-dashboard-role-positions-v1';
let manualPositions=new Map(),autoLayout=null;
try{manualPositions=readRolePositions(localStorage.getItem(positionsKey));}catch{}
let camera={x:0,y:0,scale:1},cameraTarget=null,cameraFrame=null,savedCamera=null,graph=null,pending='fit',layoutFrame=null,layoutAnimation=null,drag=null,ignoreClick=false,renameRole=null;
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const iconPaths={machine:'<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8M12 16v5M7 7h.01"/>',alert:'<path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5M12 17h.01"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',tasks:'<path d="m3 6 2 2 3-4M11 6h10M3 13h5M11 13h10M3 20h5M11 20h10"/>',chart:'<path d="M3 3v18h18M6 15l4-5 4 3 6-8"/>',fit:'<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>',book:'<path d="M12 5c-3-2-7-2-10 0v15c3-2 7-2 10 0 3-2 7-2 10 0V5c-3-2-7-2-10 0Zm0 0v15"/>',layers:'<path d="m12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',minus:'<path d="M5 12h14"/>',plus:'<path d="M5 12h14M12 5v14"/>',reset:'<path d="m6 6 12 12M18 6 6 18"/>',grip:'<path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01" stroke-width="3"/>',check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]||''}</svg>`;
const palette={lead:{accent:'#886024',line:'#C6AA78'},research:{accent:'#5D6772',line:'#B5BFC9'},build:{accent:'#35529B',line:'#8EADF1'},test:{accent:'#2E756D',line:'#7BC5B8'},verify:{accent:'#685B86',line:'#B9ADD8'},deliver:{accent:'#785574',line:'#C6A4C4'}};
let searchOpen=false,metricsOpen=!liveMode,chartSelection=null;
let liveSeries=[],liveChartPoints=[],liveChartPin=null,liveChartScope='all',chartMachine='vasp';
let timeSeries=liveMode?[]:metricSeries(data),chartPosition=null,chartDrag=null,chartDragFrame=null;

const openTasks=new Set(),openEvidence=new Set();
let aliases={};try{const value=JSON.parse(localStorage.getItem('agent-dashboard-role-names')||'{}');if(value&&typeof value==='object'&&!Array.isArray(value))aliases=Object.fromEntries(Object.entries(value).filter(([k,v])=>typeof v==='string'&&v.length<=32));}catch{}
const roleColor=id=>palette[data.roles.find(r=>r.id===id)?.kind]||palette.build;
const roleMachine=id=>data.machines.find(m=>m.id===data.roles.find(r=>r.id===id)?.machine_id);
const roleCluster=id=>data.clusters.find(c=>c.id===data.roles.find(r=>r.id===id)?.cluster_id);
const roleName=id=>(liveMode?'':aliases[data.meta.code+':'+id]||aliases[data.mode+':'+id])||data.roles.find(r=>r.id===id)?.name||id;
const stateDot=state=>`<span class="node-state ${h(state)}">${h(shortStates[state]||state)}</span>`;
const announce=text=>{$('announcement').textContent=text;};
const isRelated=id=>!selected||id===selected||data.edges.some(e=>(e.from===selected&&e.to===id)||(e.to===selected&&e.from===id));
function matches(id){return !query||[roleName(id),id,roleMachine(id)?.name||'',roleCluster(id)?.name||'',roleCluster(id)?.run_id||'',...data.agents.filter(a=>a.role_id===id).flatMap(a=>[a.alias,a.id]),...data.tasks.filter(t=>t.role===id).flatMap(t=>[t.id,t.name])].some(t=>t.toLowerCase().includes(query));}
function render(){
  if(selected&&!data.roles.some(r=>r.id===selected))selected=null;
  $('run-code').textContent=data.meta.code;
  $('graph-count').textContent=`${data.machines.length} 机器 / ${data.clusters.length} 集群 / ${data.roles.length} 角色 / ${data.agents.length} 实例`;
  if(liveMode){
    $('runtime-empty').hidden=!!data.machines.length;
    $('run-summary').innerHTML=runtimeSummaryMarkup(data);
  }else{
    const s=summary(data),tp=throughput(data,1),issues=data.roles.filter(roleHasIssue);
    $('run-summary').innerHTML=`<span class="machine-summary" title="${data.machines.length} 台模拟机器 / ${data.clusters.length} 个集群" aria-label="${data.machines.length} 台机器，${data.clusters.length} 个集群">${icon('machine')}<strong>${data.machines.length}</strong></span><span class="summary-accepted" title="已验收 ${s.accepted} / ${s.tasks}" aria-label="已验收 ${s.accepted} / ${s.tasks}">${icon('check')}<strong>${s.accepted}/${s.tasks}</strong></span><span class="status-summary" title="${s.active} 个运行实例" aria-label="${s.active} 个运行实例"><i class="tiny-dot"></i><strong>${s.active}</strong></span><span><strong>${tp.partial?'≥ ':''}${tp.tps.toFixed(0)}</strong>tok/s</span><span class="budget-summary" title="预算 ${money(data.budget)}；${s.unknownCost} 条未计价调用"><strong>${s.unknownCost?'≥ ':''}${money(s.cost)}</strong>USD</span>${issues.length?`<button class="warning" data-open-role="${issues[0].id}">${issues.length} 告警</button>`:''}`;
  }
  const taskLabel=showTasks?'隐藏任务':'显示任务';$('toggle-tasks').setAttribute('aria-pressed',showTasks);$('toggle-tasks').setAttribute('aria-label',taskLabel);$('toggle-tasks').title=taskLabel;
  $('edge-lens').hidden=true;renderGroups();renderNodes();renderChart();
}
function renderGroups(){
  $('machine-groups').innerHTML=data.machines.map(m=>{
    const ss=scopeSummary(data,{machineId:m.id});
    return `<section class="machine-frame ${m.status==='online'?'':'machine-offline'}" data-machine-id="${m.id}" aria-label="${h(m.name)} 机器"><button class="machine-heading" data-focus-machine="${m.id}" title="${liveMode?`定位机器 · ${ss.instances} 实例`:`定位机器 · ${ss.accepted}/${ss.tasks} 验收 · 已计价 ${money(ss.cost)}`}" aria-label="定位机器 ${h(m.name)}">${icon('machine')}<span class="machine-title"><strong>${h(m.name)}</strong><small>${h(m.os)} · ${ss.instances} 实例</small></span><span class="machine-health ${m.status}">${liveMode?'已观测':m.status==='online'?'在线':'离线'}</span></button></section>`;
  }).join('');
  $('cluster-groups').innerHTML=data.clusters.map(c=>{
    const ss=scopeSummary(data,{clusterId:c.id}),issues=data.roles.filter(r=>r.cluster_id===c.id&&roleHasIssue(r));
    const completed=liveMode?data.tasks.filter(task=>task.cluster_id===c.id&&task.state==='completed').length:ss.accepted;
    return `<section class="cluster-frame" data-cluster-id="${c.id}" aria-label="${h(c.name)} 集群"><div class="cluster-heading"><span><strong>${h(c.name)}</strong><small title="${h(c.runtime)} · ${h(c.run_id)}">${h(c.runtime)}</small></span>${issues.length?`<button class="cluster-alert" data-open-role="${issues[0].id}" aria-label="${h(c.name)} ${issues.length} 个角色告警">${icon('alert')}${issues.length}</button>`:`<span class="cluster-count ${ss.tasks>0&&completed===ss.tasks?'completed':''}" title="${liveMode?'CLI 已完成任务':'已验收任务'}">${completed}/${ss.tasks}</span>`}</div></section>`;
  }).join('');
}
function taskRows(tasks){
  return tasks.map(t=>`<details class="task-row" data-task-id="${t.id}" ${openTasks.has(t.id)?'open':''}><summary><span class="task-marker ${t.state}" aria-hidden="true">${markers[t.state]||'·'}</span><span class="task-title" title="${h(t.name)}">${h(t.name)}</span><span class="task-state ${t.state}">${h(shortStates[t.state])}</span><span class="task-arrow" aria-hidden="true">›</span></summary><div class="task-body"><p class="task-full-name">${h(t.name)}</p><div class="task-meta">${t.id} · ${t.milestone} · ${t.priority} · 范围 v3</div><p><strong>验收条件</strong> ${h(t.criterion)}</p>${t.blocker&&t.state==='blocked'?`<p class="blocker">${h(t.blocker)}</p>`:''}${t.depends.length?`<div class="dependency-buttons">前置 ${t.depends.map(id=>{const dep=data.tasks.find(x=>x.id===id);return `<button data-jump-task="${id}">${id} · ${h(roleName(dep.role))}</button>`;}).join('')}</div>`:''}${t.evidence&&['accepted','submitted'].includes(t.state)?`<p><button class="inline-action" data-evidence="${t.evidence}">${openEvidence.has(t.evidence)?'收起证据':t.state==='accepted'?'查看验收证据':'查看提交物'}</button></p>${openEvidence.has(t.evidence)?`<pre class="inline-evidence">模拟证据\n${h(evidence[t.evidence].body)}</pre>`:''}`:''}</div></details>`).join('');
}
function renderNodes(){
  rendering=true;
  const scrollPositions=Object.fromEntries([...document.querySelectorAll('.flow-node.expanded')].map(n=>[n.dataset.roleId,n.querySelector('.node-inline')?.scrollTop||0]));
  if(layoutAnimation){cancelAnimationFrame(layoutAnimation);layoutAnimation=null;}
  nodeObserver.disconnect();
  const markup=(liveMode?data.roles.map(role=>runtimeRoleMarkup(role,data,{
    expanded:selected===role.id,showTasks,related:isRelated(role.id),matched:matches(role.id),color:roleColor(role.id),
  })):data.roles.map(r=>{
    const s=summary(data,r.id),last=recentRoleCall(data,r.id),as=data.agents.filter(a=>a.role_id===r.id),ts=data.tasks.filter(t=>t.role===r.id),expanded=selected===r.id;
    const tps=last.tps===null?'—':last.tps.toFixed(0);
    const name=roleName(r.id);
    const head=`<div class="node-head" title="拖动标题可移动角色"><span class="role-grip" aria-hidden="true">⋮</span><span class="node-mark" title="${h(name)}身份标记">${r.initial}</span><span class="node-name" title="${h(name)}">${h(name)}</span>${as.length>1?`<span class="node-instance-count" title="${as.length} 个运行实例">×${as.length}</span>`:''}${stateDot(r.state)}</div>`;
    const normalBody=`<div class="node-current ${roleHasIssue(r)?'node-alert':''}" title="${h(r.task)}">${roleHasIssue(r)?icon('alert'):''}${h(r.task)}</div><div class="node-metrics"><span class="metric-tps" title="最近一次模型调用的生成速率"><small>TPS</small><b>${tps}</b></span><span class="metric-cost"><small>Cost</small><b>${s.unknownCost?'≥ ':''}${money(s.cost)}</b></span><span class="metric-progress ${s.accepted>0?'has-accepted':''}"><small>验收</small><b>${s.accepted}/${s.tasks}</b></span></div><div class="node-progress" aria-hidden="true">${ts.map(t=>`<i class="${t.state}"></i>`).join('')}</div>`;
    const compactBody=showTasks?normalBody.slice(normalBody.indexOf('<div class="node-metrics">'),normalBody.indexOf('<div class="node-progress"')):normalBody;
    const taskOverview=showTasks&&!expanded?`<div class="overview-tasks">${ts.map(t=>`<button class="overview-task" data-jump-task="${t.id}" aria-label="${h(t.id+' '+t.name+'，'+shortStates[t.state])}"><span class="task-marker ${t.state}">${markers[t.state]||'·'}</span><span class="task-title" title="${h(t.name)}">${h(t.name)}</span><span class="task-state ${t.state}">${shortStates[t.state]}</span></button>`).join('')}</div>`:'';
    return `<article class="flow-node state-${r.state} ${showTasks&&!expanded?'tasks-visible':''} ${expanded?'expanded selected':''} ${isRelated(r.id)?'':'unrelated'} ${matches(r.id)?'':'search-miss'}" data-role-id="${r.id}" style="--role-accent:${roleColor(r.id).accent};--role-line:${roleColor(r.id).line}" aria-label="${h(name)}角色"><button class="node-trigger" data-open-role="${r.id}" aria-expanded="${expanded}" aria-label="${expanded?'收起':'展开'}${h(name)}节点">${head}${expanded?`<div class="node-meta">${h(roleMachine(r.id).name)} · ${h(roleCluster(r.id).name)} · ${as.length} 实例</div>`:compactBody}</button>${expanded?`<button class="node-close" data-close-node aria-label="收起${h(name)}节点详情">×</button><div class="node-inline">${roleHasIssue(r)?`<div class="node-alert expanded-alert">${icon('alert')}<span>${h(ts.find(t=>t.state==='blocked')?.blocker||r.task)}</span></div>`:''}<div class="node-facts"><div class="node-fact"><label>生成 TPS</label><span class="node-value"><strong>${tps}</strong><em>tok/s</em></span></div><div class="node-fact"><label>已计价费用</label><span class="node-value"><strong>${s.unknownCost?'≥ ':''}${money(s.cost)}</strong></span></div><div class="node-fact ${s.accepted>0?'has-accepted':''}"><label>已验收任务</label><span class="node-value"><strong>${s.accepted}</strong><em>/ ${s.tasks}</em></span></div></div>${s.unknownUsage?'<div class="node-note warning">远端另有 1 次调用用量未知；费用为已知小计。</div>':''}<section class="node-section section-tasks"><h3 class="node-section-title">任务与状态<span class="section-count">${ts.length}</span></h3>${taskRows(ts)}</section><section class="node-section section-instances"><h3 class="node-section-title">运行实例<span class="section-count">${as.length}</span></h3>${as.map(a=>`<div class="instance-line"><span>${h(a.alias)}</span>${stateDot(a.state)}</div><span class="instance-id">${h(a.id)} · ${h(roleMachine(r.id).name)} · ${h(a.model)}${a.parent_id?' · 上级 '+h(data.agents.find(x=>x.id===a.parent_id)?.alias):r.runtime==='Antigravity'?' · 共享看板':' · 独立实例'}</span>`).join('')}</section><section class="node-section section-usage"><h3 class="node-section-title">职责与用量<button class="node-rename" data-rename="${r.id}">重命名</button></h3>${renameRole===r.id?`<form class="node-rename-form" data-rename-role="${r.id}"><input name="roleName" aria-label="角色名称" value="${h(name)}" maxlength="32" required><button type="submit">保存</button></form>`:''}<p class="node-note" style="padding:0;background:none">${h(r.brief)}</p><div class="node-meta">输入 ${compact(s.input)} · 输出 ${compact(s.output)} · 缓存读取 ${compact(s.cache)}${last.ttft!==null?' · TTFT '+last.ttft.toFixed(1)+'s':''}</div></section></div>`:taskOverview}</article>`;
  })).join('');
  const template=document.createElement('template');template.innerHTML=markup;
  const existing=new Map([...$('nodes').children].map(n=>[n.dataset.roleId,n]));
  for(const fresh of [...template.content.children]){
    let node=existing.get(fresh.dataset.roleId);
    if(!node){node=fresh;$('nodes').append(node);}
    else{
      existing.delete(fresh.dataset.roleId);node.className=fresh.className;node.style.setProperty('--role-accent',roleColor(fresh.dataset.roleId).accent);node.style.setProperty('--role-line',roleColor(fresh.dataset.roleId).line);node.setAttribute('aria-label',fresh.getAttribute('aria-label'));
      if(node.innerHTML!==fresh.innerHTML){
        const trigger=node.querySelector('.node-trigger'),nextTrigger=fresh.querySelector('.node-trigger');
        const hadFocus=node.contains(document.activeElement);
        trigger.innerHTML=nextTrigger.innerHTML;
        trigger.setAttribute('aria-label',nextTrigger.getAttribute('aria-label'));trigger.setAttribute('aria-expanded',nextTrigger.getAttribute('aria-expanded'));
        [...node.children].filter(child=>child!==trigger).forEach(child=>child.remove());
        [...fresh.children].filter(child=>child!==nextTrigger).forEach(child=>node.append(child));
        if(hadFocus&&!node.contains(document.activeElement))trigger.focus({preventScroll:true});
        if(!reduceMotion.matches)node.querySelector('.node-inline')?.animate([{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:180,easing:'ease-out'});
      }
    }
    node.style.width='';node.style.height='';nodeObserver.observe(node);
    const body=node.querySelector('.node-inline');if(body)body.scrollTop=scrollPositions[node.dataset.roleId]||0;
  }
  existing.forEach(node=>node.remove());
  if(idTooltipTrigger&&!idTooltipTrigger.isConnected)hideIdentity();
  rendering=false;updateSearch();scheduleLayout();
}
function updateSearch(){
  const count=data.roles.filter(r=>matches(r.id)).length;
  $('empty-search').hidden=!query||count>0;
  $('search-result').textContent=query?count+' 角色':'';
  document.querySelectorAll('.flow-node').forEach(n=>n.classList.toggle('search-miss',!matches(n.dataset.roleId)));
}
function scheduleLayout(){if(layoutFrame)return;layoutFrame=requestAnimationFrame(()=>{layoutFrame=null;performLayout();});}
function performLayout(){
  if(activePointer!==null){layoutDeferred=true;return;}
  if(layoutAnimation){cancelAnimationFrame(layoutAnimation);layoutAnimation=null;}
  if(!data.machines.length){
    graph=null;$('edges').replaceChildren();$('edge-labels').replaceChildren();
    return;
  }
  const nodes=[...document.querySelectorAll('.flow-node')],sizes={};
  nodes.forEach(n=>{n.style.width='';n.style.height='';});
  nodes.forEach(n=>{
    const {width,height}=n.getBoundingClientRect();
    sizes[n.dataset.roleId]={width:width/camera.scale,height:height/camera.scale};
  });
  if(data.roles.some(r=>!sizes[r.id]))return;
  autoLayout=layoutFleet(data,sizes,showTasks?24:36);
  const next=layoutManualRoles(data,autoLayout,manualPositions),wasReady=!!graph;
  let nextCamera=null;
  if(pending?.startsWith('machine:'))nextCamera=machineCamera(pending.slice(8),next);
  else if(pending==='fit'||pending==='fit-all')nextCamera=fittedCamera(next,pending==='fit-all');
  else if(pending==='restore'&&savedCamera){nextCamera={...savedCamera};savedCamera=null;}
  else if(pending==='reveal'&&selected)nextCamera=revealedCamera(selected,next);
  pending=null;animateLayout(next);
  if(nextCamera)moveCamera(nextCamera,wasReady?240:0);
}
function paintLayout(layout,sizing=false){
  graph=layout;$('world').style.width=layout.width+'px';$('world').style.height=layout.height+'px';
  for(const [id,p] of Object.entries(layout.positions)){
    const node=document.querySelector(`[data-role-id="${id}"]`);
    node.style.left='0';node.style.top='0';node.style.transform=`translate3d(${p.x}px,${p.y}px,0)`;
    node.style.width=sizing?p.width+'px':'';node.style.height=sizing?p.height+'px':'';
  }
  for(const [kind,rects] of [['machine',layout.machines],['cluster',layout.clusters]]){
    for(const [id,p] of Object.entries(rects)){
      const element=document.querySelector(`[data-${kind}-id="${id}"]`);
      Object.assign(element.style,{transform:`translate3d(${p.x}px,${p.y}px,0)`,width:p.width+'px',height:p.height+'px'});
    }
  }
  drawEdges();
}
function animateLayout(next){
  if(!graph||reduceMotion.matches||Object.entries(next.positions).every(([id,p])=>graph.positions[id]&&['x','y','width','height'].every(k=>Math.abs(p[k]-graph.positions[id][k])<.6))){paintLayout(next);$('world').dataset.layoutAnimating='false';return;}
  const from=graph,start=performance.now();let frames=0;paintLayout(blendLayout(from,next,0),true);$('world').dataset.layoutAnimating='true';
  const frame=now=>{
    frames++;
    const t=reduceMotion.matches?1:Math.min(1,(now-start)/240);
    if(t<1){paintLayout(blendLayout(from,next,easeOut(t)),true);layoutAnimation=requestAnimationFrame(frame);}
    else{layoutAnimation=null;paintLayout(next);$('world').dataset.layoutAnimating='false';$('world').dataset.layoutFrames=frames;$('world').dataset.layoutElapsedMs=Math.round(now-start);}
  };
  layoutAnimation=requestAnimationFrame(frame);
}
function drawEdges(){
  if(!graph)return;const layers=new Set([...document.querySelectorAll('[data-layer]:checked')].map(x=>x.dataset.layer));
  if(!$('edges').querySelector('defs'))$('edges').innerHTML=`<title>机器与角色协作关系</title><desc>实线从属、虚线通信、点线任务依赖；跨机关系带机器标记。</desc><defs>${edgeArrowMarker('coordination-arrow','edge-arrow')}</defs>`;
  const visible=new Set();
  data.edges.forEach((e,index)=>{
    if(!layers.has(e.kind))return;const a=graph.positions[e.from],b=graph.positions[e.to];if(!a||!b)return;
    const fromRole=data.roles.find(r=>r.id===e.from),toRole=data.roles.find(r=>r.id===e.to),cross=fromRole.machine_id!==toRole.machine_id;
    const am=graph.machines[fromRole.machine_id],bm=graph.machines[toRole.machine_id];
    const between=!cross&&data.roles.some(r=>r.machine_id===fromRole.machine_id&&r.id!==e.from&&r.id!==e.to&&graph.positions[r.id].y>Math.min(a.y,b.y)&&graph.positions[r.id].y<Math.max(a.y,b.y));
    const far=cross&&Math.abs(data.machines.findIndex(m=>m.id===fromRole.machine_id)-data.machines.findIndex(m=>m.id===toRole.machine_id))>1;
    const bottom=far?Math.max(...Object.values(graph.machines).map(m=>m.y+m.height))+32+(e.feedback?34:0):null;
    const route=graph.manual?movedRoleEdgeRoute(a,b,Object.values(graph.positions),e.feedback):roleEdgeRoute(a,b,am,bm,{between,feedback:e.feedback,bottom});
    const {path,label:{x:lx,y:ly}}=route;
    const line=e.planned?'#A59E8A':e.feedback?'#C6AA78':cross?'#9BAFB8':e.kind==='message'?'#ADB9C5':e.kind==='dependency'?'#B4A9BE':'#B7AEA2';
    const related=selected&&(e.from===selected||e.to===selected),dim=(selected&&!related)||(query&&(!matches(e.from)||!matches(e.to)));
    const cls=`${e.kind==='message'?'communication':e.kind==='dependency'?'dependency':''} ${e.feedback?'feedback':''} ${cross?'cross-machine':''} ${e.planned?'planned':''} ${related?'related':''} ${dim?'dim':''}`;
    visible.add(String(index));
    let mark=$('edges').querySelector(`[data-edge-path="${index}"]`);
    if(!mark){mark=document.createElementNS('http://www.w3.org/2000/svg','path');mark.dataset.edgePath=index;mark.setAttribute('marker-end','url(#coordination-arrow)');$('edges').append(mark);}
    mark.setAttribute('class','edge-path '+cls);mark.setAttribute('d',path);mark.style.stroke=line;
    const label=e.kind==='dependency'?e.label:e.planned?'待移交':e.kind==='delegates'?(liveMode?e.label:'委派'):e.label.replace('提交 · ','提交 ').replace('测试 · ','测试 ').replace('返工 · ','返工 ');
    let badge=$('edge-labels').querySelector(`[data-edge="${index}"]`);
    if(!badge){badge=document.createElement('button');badge.dataset.edge=index;$('edge-labels').append(badge);}
    badge.style.setProperty('--edge-color',line);
    badge.className=`edge-label ${cross?'cross-machine':''} ${related?'related':''} ${dim?'dim':''} ${e.planned?'planned':''}`;
    badge.style.left=lx+'px';badge.style.top=ly+'px';const text=(cross?'⇄ ':'')+label;if(badge.textContent!==text)badge.textContent=text;badge.title=cross?roleMachine(e.from).name+' → '+roleMachine(e.to).name:label;
    badge.setAttribute('aria-label',roleName(e.from)+'到'+roleName(e.to)+'：'+label);
  });
  $('edges').querySelectorAll('[data-edge-path]').forEach(el=>{if(!visible.has(el.dataset.edgePath))el.remove();});
  $('edge-labels').querySelectorAll('[data-edge]').forEach(el=>{if(!visible.has(el.dataset.edge))el.remove();});
  $('edges').setAttribute('viewBox',`0 0 ${graph.width} ${graph.height}`);
}
function applyCamera(){
  $('world').style.transform=`translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`;
  $('zoom-value').textContent=Math.round(camera.scale*100)+'%';$('edge-lens').hidden=true;
}
function cancelCameraMotion(){
  if(cameraFrame!==null)cancelAnimationFrame(cameraFrame);
  cameraFrame=null;cameraTarget=null;
  $('world').dataset.cameraAnimating='false';
}
function takeCameraControl(){
  cancelCameraMotion();pending=null;savedCamera=null;
}
function moveCamera(target,duration=200){
  cancelCameraMotion();
  const from={...camera};cameraTarget={...target};
  if(!duration||reduceMotion.matches||['x','y','scale'].every(k=>Math.abs(from[k]-target[k])<.001)){
    camera={...target};cameraTarget=null;$('world').dataset.cameraAnimating='false';applyCamera();return;
  }
  const start=performance.now();$('world').dataset.cameraAnimating='true';
  const frame=now=>{
    const t=reduceMotion.matches?1:Math.min(1,(now-start)/duration);
    camera=blendCamera(from,target,easeOut(t));applyCamera();
    if(t<1)cameraFrame=requestAnimationFrame(frame);
    else{cameraFrame=null;cameraTarget=null;$('world').dataset.cameraAnimating='false';}
  };
  cameraFrame=requestAnimationFrame(frame);
}
function fittedCamera(layout=graph,overview=false){
  if(!layout)return {...camera};const v=$('viewport'),ps=Object.values(layout.machines),left=Math.min(...ps.map(p=>p.x)),top=Math.min(...ps.map(p=>p.y)),right=Math.max(...ps.map(p=>p.x+p.width)),bottom=Math.max(...ps.map(p=>p.y+p.height))+80;
  if(v.clientWidth<760&&!overview){const p=layout.positions[selected||data.roles[0].id];return {scale:1,x:(v.clientWidth-p.width)/2-p.x,y:125-p.y};}
  const scale=Math.max(.15,Math.min(1,(v.clientWidth-120)/(right-left),(v.clientHeight-(showTasks?62:95))/(bottom-top)));
  return {scale,x:(v.clientWidth-(right-left)*scale)/2-left*scale,y:(v.clientHeight-(bottom-top)*scale)/2-top*scale+14};
}
function machineCamera(id,layout=graph){
  const p=layout.machines[id],v=$('viewport');if(!p)return camera;
  const scale=Math.min(1,(v.clientWidth-40)/p.width,(v.clientHeight-90)/p.height);
  return {scale,x:(v.clientWidth-p.width*scale)/2-p.x*scale,y:60-p.y*scale};
}
function focusMachine(id){
  if(selected){selected=null;renameRole=null;savedCamera=null;pending='machine:'+id;renderNodes();}
  else moveCamera(machineCamera(id),240);
}
function fitView(){finishDrag(true);takeCameraControl();moveCamera(fittedCamera(graph,true),240);}
function revealedCamera(id,layout=graph){
  const p=layout.positions[id],v=$('viewport'),next={...camera};if(!p)return next;
  const scale=Math.min(1,(v.clientWidth-32)/p.width);if(next.scale<scale){next.scale=scale;next.x=(v.clientWidth-p.width*scale)/2-p.x*scale;next.y=102-p.y*scale;}
  const margin=24,topMargin=102,bottomMargin=50;
  const left=p.x*next.scale+next.x,right=(p.x+p.width)*next.scale+next.x,top=p.y*next.scale+next.y,bottom=(p.y+p.height)*next.scale+next.y;
  if(right>v.clientWidth-margin)next.x-=right-v.clientWidth+margin;if(left<margin)next.x+=margin-left;
  if(bottom>v.clientHeight-bottomMargin)next.y-=bottom-v.clientHeight+bottomMargin;if(top+Math.min(0,v.clientHeight-bottomMargin-bottom)<topMargin)next.y=topMargin-p.y*next.scale;
  return next;
}
function revealRole(id){moveCamera(revealedCamera(id),200);}
function zoom(factor){const v=$('viewport'),base=cameraTarget||camera;finishDrag(true);takeCameraControl();moveCamera(zoomCameraAt(base,factor,v.clientWidth/2,v.clientHeight/2),180);}
function openRole(id,taskId=null,toggle=false){
  if(!data.roles.some(r=>r.id===id))return;
  if(selected===id&&!taskId&&toggle){closeRole();return;}
  if(!selected)savedCamera={...camera};selected=id;renameRole=null;
  if(taskId)openTasks.add(taskId);
  pending='reveal';renderNodes();announce('已在画布内展开'+roleName(id));
}
function closeRole(){selected=null;renameRole=null;pending='restore';renderNodes();announce('已收起节点详情');}
function showEdge(index){
  const e=data.edges[index],label=document.querySelector(`[data-edge="${index}"]`);if(!e||!label)return;
  const lens=$('edge-lens'),r=label.getBoundingClientRect(),v=$('viewport').getBoundingClientRect();
  const names={delegates:'实例从属 / 委派',message:e.handoff?'控制权移交':'消息通信',dependency:'任务依赖的角色级投影'};
  const explanation=e.kind==='delegates'?'实例委派关系。':e.kind==='dependency'?'关联任务的前置依赖。':e.planned?'这条关系尚未发生：等待前置验收后移交，不计为已执行通信。':'角色间的通信摘要。';
  lens.innerHTML=`<button class="node-close" data-close-edge aria-label="关闭关系详情">×</button><div class="edge-kind">${h(names[e.kind])}</div><h2>${h(roleName(e.from))} → ${h(roleName(e.to))}</h2><p>${h(e.label)}${e.taskName?' · '+h(e.taskName):''}</p><p>${explanation}</p><p>${h(roleMachine(e.from).name)} / ${h(roleCluster(e.from).name)} → ${h(roleMachine(e.to).name)} / ${h(roleCluster(e.to).name)}</p><button class="inline-action" data-open-role="${e.to}">展开${h(roleName(e.to))}节点</button>${e.kind==='dependency'?`<button class="inline-action" data-jump-task="${e.label.split(' → ').at(-1)}">展开依赖任务</button>`:''}`;
  lens.hidden=false;lens.style.left=Math.max(16,Math.min(v.width-lens.offsetWidth-16,r.left-v.left+r.width/2-lens.offsetWidth/2))+'px';lens.style.top=Math.max(104,Math.min(v.height-lens.offsetHeight-48,r.top-v.top+24))+'px';
}
const nodeObserver=new ResizeObserver(()=>{if(!layoutAnimation)scheduleLayout();});
document.addEventListener('click',event=>{
  const taskSummary=event.target.closest('.task-row > summary');
  if(taskSummary){event.preventDefault();const row=taskSummary.parentElement;row.open=!row.open;row.open?openTasks.add(row.dataset.taskId):openTasks.delete(row.dataset.taskId);if(row.open&&!reduceMotion.matches)row.querySelector('.task-body').animate([{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'translateY(0)'}],{duration:160,easing:'ease-out'});scheduleLayout();return;}
  const b=event.target.closest('button');if(!b)return;
  if(liveMode&&b.dataset.copyTask!==undefined){void copyIdentity(b);return;}
  if(liveMode&&openRuntimeTechnical(b))return;
  if(b.dataset.focusMachine)focusMachine(b.dataset.focusMachine);
  if(b.dataset.openRole)openRole(b.dataset.openRole,null,b.classList.contains('node-trigger'));
  if(b.hasAttribute('data-close-node'))closeRole();
  if(b.dataset.jumpTask){const t=data.tasks.find(t=>t.id===b.dataset.jumpTask);if(t)openRole(t.role,t.id);}
  if(b.dataset.edge!==undefined)showEdge(Number(b.dataset.edge));
  if(b.hasAttribute('data-close-edge'))$('edge-lens').hidden=true;
  if(b.dataset.rename){renameRole=b.dataset.rename;renderNodes();requestAnimationFrame(()=>document.querySelector('.node-rename-form input')?.focus());}
  if(b.dataset.evidence){const id=b.dataset.evidence;openEvidence.has(id)?openEvidence.delete(id):openEvidence.add(id);pending='reveal';renderNodes();}
  if(b.id==='toggle-search')toggleSearch();
  if(b.id==='toggle-metrics'||b.id==='chart-close')toggleMetrics();
  if(b.id==='chart-reset'){chartSelection=null;liveChartPin=null;updateChartReadout();}
  if(liveMode&&b.dataset.chartScope!==undefined){
    liveChartScope=b.dataset.chartScope;liveChartPin=null;chartSelection=null;renderRuntimeChart();
  }
  if(b.dataset.chartPoint!==undefined){chartSelection=Number(b.dataset.chartPoint);if(liveMode)liveChartPin=liveChartPoints[chartSelection]?.key??null;updateChartReadout(chartSelection);}
  if(b.id==='fit-view')fitView();if(b.id==='reset-layout')resetLayout();if(b.id==='zoom-in')zoom(1.15);if(b.id==='zoom-out')zoom(1/1.15);
  if(b.id==='toggle-tasks'){showTasks=!showTasks;pending=selected?'reveal':'fit';render();}
});
document.addEventListener('toggle',event=>{if(event.target.matches?.('.task-row')){const id=event.target.dataset.taskId;event.target.open?openTasks.add(id):openTasks.delete(id);scheduleLayout();}},true);
document.addEventListener('submit',event=>{const form=event.target;if(!form.matches('.node-rename-form'))return;event.preventDefault();const name=new FormData(form).get('roleName').trim();if(!name)return;aliases[data.meta.code+':'+form.dataset.renameRole]=name;let stored=true;try{localStorage.setItem('agent-dashboard-role-names',JSON.stringify(aliases));}catch{stored=false;}renameRole=null;render();announce(stored?'名称已保存到本地':'名称已更新，浏览器未允许保存');});
$('search').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();updateSearch();drawEdges();});
$('search').addEventListener('keydown',e=>{if(e.key==='Enter'){const r=data.roles.find(r=>matches(r.id));if(r)openRole(r.id);}});
document.querySelectorAll('[data-layer]').forEach(el=>el.addEventListener('change',drawEdges));
document.addEventListener('keydown',event=>{if($('workflow-dialog').open||$('runtime-technical-dialog').open)return;if(event.key==='Escape'){if(drag){finishDrag(true);clearTimeout(pointerRelease);settlePointer();return;}if(!$('edge-lens').hidden)$('edge-lens').hidden=true;else if(searchOpen){toggleSearch(false);}else if(selected)closeRole();return;}if(event.target.matches('input,textarea,select,[contenteditable=true]'))return;if(event.key==='/'){event.preventDefault();toggleSearch(true);}if(event.key.toLowerCase()==='f'){event.preventDefault();fitView();}});
const viewport=$('viewport');
let activePointer=null,pointerRelease=null,layoutDeferred=false,runtimeDeferred=false;

function freezeLayout(){
  if(!layoutAnimation)return;
  cancelAnimationFrame(layoutAnimation);layoutAnimation=null;layoutDeferred=true;
  $('world').dataset.layoutAnimating='false';
}
function settlePointer(){
  activePointer=null;pointerRelease=null;
  if(layoutDeferred){layoutDeferred=false;scheduleLayout();}
  if(runtimeDeferred)applyRuntimeObservation();
}
function saveRolePositions(){
  try{localStorage.setItem(positionsKey,JSON.stringify([...manualPositions]));return true;}catch{return false;}
}
function resetLayout(){
  finishDrag(true);takeCameraControl();freezeLayout();
  resetRolePositions(data,manualPositions);
  const saved=saveRolePositions();
  pending='fit-all';scheduleLayout();announce(saved?'已重置布局并适应画布':'布局已重置，浏览器未保存');
}
function finishDrag(interrupted=false){
  if(!drag)return;
  const previous=drag;drag=null;
  ignoreClick=previous.moved||interrupted;
  viewport.classList.remove('dragging');
  previous.node?.classList.remove('role-moving');
  if(viewport.hasPointerCapture(previous.id))viewport.releasePointerCapture(previous.id);
  if(previous.node&&previous.moved){
    announce(saveRolePositions()?'角色位置已保存':'角色已移动，浏览器未保存');
    layoutDeferred=true;
  }
}

document.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.isPrimary===false)return;
  clearTimeout(pointerRelease);activePointer=event.pointerId;ignoreClick=false;
  if(event.target.closest('#viewport')){cancelCameraMotion();pending=null;freezeLayout();}
},true);
function releasePointer(event){
  if(event.pointerId!==activePointer)return;
  finishDrag(event.type==='pointercancel');
  clearTimeout(pointerRelease);pointerRelease=setTimeout(settlePointer,0);
}
document.addEventListener('pointerup',releasePointer,true);
document.addEventListener('pointercancel',releasePointer,true);
window.addEventListener('blur',()=>{finishDrag(true);clearTimeout(pointerRelease);settlePointer();});
document.addEventListener('click',event=>{
  if(ignoreClick&&event.detail!==0&&event.target.closest('#viewport')){
    event.preventDefault();event.stopImmediatePropagation();
  }
},true);

viewport.addEventListener('focusin',event=>{
  const node=event.target.closest('.node-trigger');
  if(node&&node.matches(':focus-visible')&&activePointer===null&&graph&&!rendering&&!layoutFrame&&!layoutAnimation)revealRole(node.dataset.openRole);
});
viewport.addEventListener('wheel',event=>{
  if(event.defaultPrevented||!event.cancelable)return;
  const target=event.target;
  if(target.isContentEditable||target.closest('.edge-lens,.canvas-top,.canvas-search,.zoom-controls,input,select,textarea,option'))return;
  const detail=target.closest('.node-inline');
  if(!event.ctrlKey&&detail&&(detail.scrollHeight>detail.clientHeight+1||detail.scrollWidth>detail.clientWidth+1)){
    if(event.deltaX||event.deltaY){finishDrag(true);takeCameraControl();}
    return;
  }
  // Suppress the browser action even while the live canvas has no nodes.
  if(event.ctrlKey||event.deltaX||event.deltaY)event.preventDefault();
  if(!graph)return;
  const rect=viewport.getBoundingClientRect();
  const next=wheelCamera(camera,event,{width:viewport.clientWidth,height:viewport.clientHeight,x:event.clientX-rect.left,y:event.clientY-rect.top});
  if(next===camera)return;
  finishDrag(true);takeCameraControl();
  camera=next;applyCamera();
},{passive:false});
// The viewport gets the event first so eligible pinches still zoom the canvas.
document.addEventListener('wheel',event=>{
  if(event.ctrlKey&&event.cancelable&&!event.defaultPrevented)event.preventDefault();
},{passive:false});
viewport.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.isPrimary===false||!graph)return;
  const node=event.target.closest('.node-head')?.closest('.flow-node');
  if(!node&&event.target.closest('button,input,select,a,summary,.flow-node,.edge-lens,.canvas-top,.canvas-search'))return;
  const role=node&&data.roles.find(item=>item.id===node.dataset.roleId);
  if(node&&!role)return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,cx:camera.x,cy:camera.y,scale:camera.scale,node,moved:false};
  if(role){
    drag.key=rolePositionKey(data,role);drag.origin=graph.positions[role.id];
    drag.base={...autoLayout,positions:graph.positions};
  }
});
viewport.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.id)return;
  const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
  if(!drag.moved){
    if(Math.abs(dx)+Math.abs(dy)<=4)return;
    drag.moved=true;takeCameraControl();
    try{viewport.setPointerCapture(event.pointerId);}catch{}
    viewport.classList.add('dragging');drag.node?.classList.add('role-moving');
  }
  event.preventDefault();
  if(drag.node){
    manualPositions.set(drag.key,movedRolePosition(drag.origin,dx,dy,drag.scale));
    paintLayout(layoutManualRoles(data,drag.base,manualPositions),true);
  }else{
    camera.x=drag.cx+dx;camera.y=drag.cy+dy;applyCamera();
  }
});
viewport.addEventListener('click',event=>{
  if(!event.target.closest('button,input,select,a,summary,.flow-node,.edge-lens,.canvas-top,.canvas-search')){
    if(!$('edge-lens').hidden)$('edge-lens').hidden=true;else if(selected)closeRole();
  }
});
new ResizeObserver(()=>{viewport.style.setProperty('--canvas-height',viewport.clientHeight+'px');if(graph)scheduleLayout();}).observe(viewport);
function toggleSearch(force=!searchOpen){
  searchOpen=force;$('search-control').hidden=!searchOpen;$('toggle-search').setAttribute('aria-expanded',searchOpen);
  if(searchOpen)$('search').focus();else{query='';$('search').value='';updateSearch();drawEdges();$('toggle-search').focus();}
}
function toggleMetrics(){
  metricsOpen=!metricsOpen;$('metrics-dock').hidden=!metricsOpen;
  const label=(metricsOpen?'隐藏':'显示')+(liveMode?'用量':'时间图');
  $('toggle-metrics').setAttribute('aria-pressed',metricsOpen);$('toggle-metrics').setAttribute('aria-label',label);$('toggle-metrics').title=label;
  if(metricsOpen){positionChart();renderChart();}
}
function bindChartPoints(){
  document.querySelectorAll('[data-chart-point]').forEach(button=>{
    const read=()=>updateChartReadout(Number(button.dataset.chartPoint));
    const reset=()=>updateChartReadout();
    button.addEventListener('pointerenter',read);button.addEventListener('focus',read);
    button.addEventListener('pointerleave',reset);button.addEventListener('blur',reset);
  });
}
function updateRuntimeChartReadout(index){
  const point=index===null?null:liveChartPoints[index];
  const scope=liveSeries.filter(sample=>liveChartScope==='all'||liveChartScope==='agents'||sample.call.peer===liveChartScope);
  const stats=point??runtimeUsageStats(scope.map(sample=>sample.call));
  const pricing=chartMachine==='altium'?{source:'altium_responses'}:data.snapshot?.pricing;
  const readout=runtimeUsageReadout(stats,pricing);
  $('chart-tps').textContent=readout.rate;
  $('chart-tps').closest('.chart-key').title=readout.rateTitle;
  $('chart-cost').textContent=readout.cost;
  $('chart-cost').closest('.chart-key').title=readout.costTitle;
  $('chart-time').textContent=point?point.name+' · '+new Date(point.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):readout.coverage;
  $('chart-time').title=point?runtimePointLabel(point,pricing):readout.coverage;
  $('chart-reset').hidden=chartSelection===null;
  document.querySelectorAll('[data-chart-point]').forEach(button=>button.setAttribute('aria-pressed',Number(button.dataset.chartPoint)===chartSelection));
}
function renderRuntimeLegend(roles){
  const host=$('runtime-chart-legend');
  const choices=runtimeChartChoices(roles);
  if(!choices.some(item=>item.id===liveChartScope)){liveChartScope='all';liveChartPin=null;}
  const signature=JSON.stringify(choices);
  if(host.dataset.choices!==signature){
    host.innerHTML=choices.map(({id,name,color})=>`<button type="button" data-chart-scope="${h(id)}">${color?`<i style="--series-color:${color}" aria-hidden="true"></i>`:''}${h(name)}</button>`).join('');
    host.dataset.choices=signature;
  }
  host.querySelectorAll('[data-chart-scope]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.chartScope===liveChartScope));
}
function renderRuntimeChart(skipIfUnchanged=false){
  const range=$('chart-range').value;
  const altium=chartMachine==='altium';
  const snapshot=altium?data.altium:data.snapshot;
  const next=runtimeChartSeries(altium?data.altiumCalls:data.calls,range==='all'?null:Number(range),Date.parse(snapshot?.at));
  if(skipIfUnchanged&&next.length===liveSeries.length&&next.every((point,i)=>point.call===liveSeries[i].call))return;
  liveSeries=next;
  const roles=data.roles.filter(role=>Boolean(role.altium)===altium);
  renderRuntimeLegend(roles);
  const host=$('time-chart');
  const plot=runtimeChartPlot(runtimeChartTracks(liveSeries,roles,liveChartScope),Math.max(140,host.clientWidth),
    altium?{source:'altium_responses'}:snapshot?.pricing);
  liveChartPoints=plot.points;
  const pin=liveChartPoints.findIndex(point=>point.key===liveChartPin);
  if(pin<0)liveChartPin=null;
  chartSelection=pin<0?null:pin;
  host.innerHTML=plot.markup;
  bindChartPoints();updateRuntimeChartReadout(chartSelection);
}
function updateChartReadout(index=chartSelection){
  if(liveMode){updateRuntimeChartReadout(index);return;}
  const point=index===null?null:timeSeries[index],samples=timeSeries.filter(b=>b.tps!==null);
  const tps=point?point.tps:samples.length?samples.reduce((n,b)=>n+b.tokens,0)/(samples.length*60):null;
  const unpriced=point?point.unpriced:timeSeries.reduce((n,b)=>n+b.unpriced,0),cost=point?point.knownCost:timeSeries.reduce((n,b)=>n+b.knownCost,0);
  $('chart-tps').textContent=tps===null?'—':(point?.partial||!point&&samples.some(b=>b.partial)?'≥ ':'')+tps.toFixed(1);
  $('chart-tps').closest('.chart-key').title=point?(tps===null?'该分钟没有 TPS 采集记录':'该分钟已观测输出吞吐'):`全部机器：已采集 ${samples.length} / ${timeSeries.length} 分钟的平均吞吐；未知分钟不补零`;
  $('chart-cost').textContent=point&&unpriced?'—':(unpriced?'≥ ':'')+money(cost);
  $('chart-cost-unit').textContent=point?'/min':'/'+timeSeries.length+'m';
  $('chart-time').textContent=point?point.time:timeSeries[0].time+'–'+timeSeries.at(-1).time;
  $('chart-cost').title=`已计价 ${money(cost)}；${unpriced} 条未计价`;
  $('chart-reset').hidden=chartSelection===null;
  document.querySelectorAll('[data-chart-point]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.chartPoint)===chartSelection));
  const cursor=$('chart-cursor');if(cursor){cursor.hidden=!point;if(point)cursor.style.left=chartX(index)+'px';}
}
function chartX(index){const width=$('time-chart').clientWidth;return timeSeries.length===1?(width+28)/2:50+index*(width-72)/(timeSeries.length-1);}
function renderChart(){
  if(!metricsOpen)return;
  if(liveMode){renderRuntimeChart();return;}
  if(!timeSeries.length)return;
  const width=$('time-chart').clientWidth,start=50,end=width-22,step=timeSeries.length===1?44:(end-start)/(timeSeries.length-1),maxCost=Math.ceil(Math.max(2,...timeSeries.map(b=>b.knownCost)));
  const maxTps=Math.max(80,...timeSeries.map(b=>b.tps??0)),y=b=>48-b.tps/maxTps*34;
  let svg=`<svg viewBox="0 0 ${width} 140" role="img" aria-label="${timeSeries[0].time} 至 ${timeSeries.at(-1).time}，TPS 与每分钟已计价费用，共用时间轴；无 TPS 记录的时段留空"><title>TPS 与费用时间图</title><defs><linearGradient id="tps-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8EADF1" stop-opacity=".22"/><stop offset="1" stop-color="#8EADF1" stop-opacity="0"/></linearGradient></defs>`;
  for(const [value,yy] of [[maxTps,14],[maxTps/2,31],[0,48]])svg+=`<line x1="${start}" x2="${end}" y1="${yy}" y2="${yy}" class="chart-grid"/><text x="37" y="${yy+4}" text-anchor="end" class="chart-axis">${value}</text>`;
  let segment=[];
  function drawSegment(){if(!segment.length)return;const path=segment.map((p,i)=>(i?'L':'M')+p.join(',')).join(' ');svg+=`<path d="${path} L${segment.at(-1)[0]},48 L${segment[0][0]},48Z" fill="url(#tps-fill)"/><path d="${path}" fill="none" stroke="#8EADF1" stroke-width="2.2"/>`;segment=[];}
  timeSeries.forEach((b,i)=>{if(b.tps===null)drawSegment();else segment.push([chartX(i),y(b)]);});drawSegment();
  for(const [value,yy] of [[maxCost,76],[0,112]])svg+=`<line x1="${start}" x2="${end}" y1="${yy}" y2="${yy}" class="chart-grid"/><text x="37" y="${yy+4}" text-anchor="end" class="chart-axis">$${value.toFixed(0)}</text>`;
  const bar=Math.min(22,step*.4),labelEvery=Math.max(1,Math.ceil((timeSeries.length-1)/Math.max(1,Math.floor((end-start)/66))));
  svg+=timeSeries.map((b,i)=>{const x=chartX(i);return `${b.tps!==null?`<circle cx="${x}" cy="${y(b)}" r="2.8" fill="#1A1A1C" stroke="#A9BFF5" stroke-width="1.5"/>`:''}<rect x="${x-bar/2}" y="${112-b.knownCost/maxCost*35}" width="${bar}" height="${b.knownCost/maxCost*35}" rx="2" fill="#C6AA78"/>${b.unpriced?`<path d="m${x} 102 5 5-5 5-5-5Z" fill="#1A1A1C" stroke="#C6AA78" stroke-width="1.5"/>`:''}${i===0||i===timeSeries.length-1||i%labelEvery===0&&(timeSeries.length-1-i)*step>=55?`<text x="${x}" y="133" text-anchor="middle" class="chart-axis">${b.time}</text>`:''}`;}).join('');
  svg+='</svg>';
  const hits=timeSeries.map((b,i)=>{const x=chartX(i),left=i===0?start-step/2:x-step/2,right=i===timeSeries.length-1?Math.min(width,x+step/2):x+step/2;return `<button class="chart-hit" style="left:${Math.max(0,left)}px;width:${right-Math.max(0,left)}px" data-chart-point="${i}" aria-label="${b.time}，TPS ${b.tps===null?'未采集':(b.partial?'至少 ':'')+b.tps.toFixed(1)}，已计价 ${money(b.knownCost)} 每分钟${b.unpriced?'，另有 '+b.unpriced+' 条未计价':''}" aria-pressed="${i===chartSelection}" title="${b.time} · TPS ${b.tps===null?'未采集':(b.partial?'≥':'')+b.tps.toFixed(1)} · ${b.unpriced?'费用未计价':money(b.knownCost)+'/min'}"></button>`;}).join('');
  $('time-chart').innerHTML=svg+hits+'<div id="chart-cursor" class="chart-cursor" hidden></div>';
  bindChartPoints();
  updateChartReadout();
}
function positionChart(position=chartPosition){
  if(!metricsOpen)return;
  const dock=$('metrics-dock'),host=dock.parentElement,pad=12;
  const maxX=Math.max(pad,host.clientWidth-dock.offsetWidth-pad),maxY=Math.max(pad,host.clientHeight-dock.offsetHeight-pad);
  chartPosition={x:Math.max(pad,Math.min(maxX,position?.x??maxX-12)),y:Math.max(pad,Math.min(maxY,position?.y??maxY-12))};
  dock.style.transform=`translate3d(${chartPosition.x}px,${chartPosition.y}px,0)`;
}
function saveChartPosition(){try{localStorage.setItem('agent-dashboard-chart-position',JSON.stringify(chartPosition));}catch{}}
try{const saved=JSON.parse(localStorage.getItem('agent-dashboard-chart-position'));if(Number.isFinite(saved?.x)&&Number.isFinite(saved?.y))chartPosition=saved;}catch{}
const from=$('chart-from'),to=$('chart-to');
if(liveMode){
  $('metrics-dock').hidden=true;$('metrics-dock').classList.add('runtime-live-chart');
  const chartTitle='Agent TPS 与估算 Cost';
  $('metrics-dock').setAttribute('aria-label',chartTitle);$('metrics-dock').querySelector('h2').textContent=chartTitle;
  $('runtime-chart-legend').hidden=false;
  $('chart-machine').hidden=!altiumEnabled;
  $('workflow-machines').hidden=!altiumEnabled;
  $('metrics-dock').querySelector('.chart-window-icon').title='Agent 用量趋势';
  $('chart-cost').textContent='未知';$('chart-cost-unit').textContent='USD';
  $('chart-range').innerHTML='<option value="15">最近 15 分钟</option><option value="60">最近 1 小时</option><option value="all" selected>全程</option>';
  $('toggle-metrics').setAttribute('aria-pressed','false');
  $('toggle-metrics').setAttribute('aria-label','显示用量');$('toggle-metrics').title='显示用量';
}else{
  const recorded=metricSeries(data,{minutes:null});
  for(const input of [from,to]){input.min=recorded[0].time;input.max=recorded.at(-1).time;}
  from.value=timeSeries[0].time;to.value=timeSeries.at(-1).time;
}
function changeChartRange(){
  if(liveMode){chartSelection=null;liveChartPin=null;renderChart();positionChart();return;}
  const range=$('chart-range').value,custom=range==='custom';$('chart-custom').hidden=!custom;
  from.setCustomValidity('');to.setCustomValidity('');
  if(custom){
    if(!from.checkValidity()){from.reportValidity();positionChart();return;}
    if(!to.checkValidity()){to.reportValidity();positionChart();return;}
    if(from.value>to.value){to.setCustomValidity('结束时间不能早于开始时间');to.reportValidity();positionChart();return;}
  }
  timeSeries=metricSeries(data,custom?{start:from.value,end:to.value}:{minutes:range==='all'?null:Number(range)});
  if(!custom){from.value=timeSeries[0].time;to.value=timeSeries.at(-1).time;}
  chartSelection=null;renderChart();positionChart();
}
$('chart-range').addEventListener('change',changeChartRange);from.addEventListener('change',changeChartRange);to.addEventListener('change',changeChartRange);
$('chart-machine').addEventListener('change',event=>{
  chartMachine=event.target.value;liveChartScope='all';changeChartRange();
});
const handle=$('chart-handle');
handle.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('select,#chart-close'))return;positionChart();chartDrag={id:e.pointerId,x:e.clientX,y:e.clientY,origin:{...chartPosition}};handle.setPointerCapture(e.pointerId);$('metrics-dock').classList.add('moving');e.preventDefault();});
handle.addEventListener('pointermove',e=>{if(!chartDrag||chartDrag.id!==e.pointerId)return;chartDrag.next={x:chartDrag.origin.x+e.clientX-chartDrag.x,y:chartDrag.origin.y+e.clientY-chartDrag.y};if(!chartDragFrame)chartDragFrame=requestAnimationFrame(()=>{chartDragFrame=null;if(chartDrag?.next)positionChart(chartDrag.next);});});
function endChartDrag(){if(!chartDrag)return;if(chartDragFrame){cancelAnimationFrame(chartDragFrame);chartDragFrame=null;}if(chartDrag.next)positionChart(chartDrag.next);chartDrag=null;$('metrics-dock').classList.remove('moving');saveChartPosition();}
handle.addEventListener('pointerup',endChartDrag);handle.addEventListener('pointercancel',endChartDrag);
$('chart-move').addEventListener('keydown',e=>{const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!delta)return;e.preventDefault();e.stopPropagation();positionChart({x:chartPosition.x+delta[0]*(e.shiftKey?40:10),y:chartPosition.y+delta[1]*(e.shiftKey?40:10)});saveChartPosition();});
new ResizeObserver(()=>positionChart()).observe($('metrics-dock'));
new ResizeObserver(()=>positionChart()).observe($('metrics-dock').parentElement);
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
new ResizeObserver(renderChart).observe($('time-chart'));

const workflowDialog=$('workflow-dialog'),workflowGraph=$('workflow-graph'),workflowPane=$('workflow-detail');
const technicalDialog=$('runtime-technical-dialog');
const idTooltip=$('runtime-id-tooltip');
let idTooltipTrigger=null;
function identityValue(button){
  const task=data.tasks.find(item=>item.uiIndex===Number(button.dataset.copyTask));
  return task?runtimeIdentity(button.dataset.copyKind,task,data.tasks):null;
}
function hideIdentity(){
  if(idTooltipTrigger)idTooltipTrigger.removeAttribute('aria-describedby');
  if(idTooltip.showPopover&&idTooltip.matches(':popover-open'))idTooltip.hidePopover();
  idTooltipTrigger=null;
}
function showIdentity(button,feedback=''){
  const id=identityValue(button);
  if(!id||!button.isConnected)return;
  button.setAttribute('aria-description',id);
  if(!idTooltip.showPopover){button.title=feedback?feedback+' · '+id:id;return;}
  if(idTooltipTrigger!==button){
    hideIdentity();idTooltipTrigger=button;
    (button.closest('dialog')??document.body).append(idTooltip);
    button.setAttribute('aria-describedby','runtime-id-tooltip');
    idTooltip.showPopover();
  }
  idTooltip.textContent=feedback?`${feedback} · ${id}`:id;
  const box=button.getBoundingClientRect();
  idTooltip.style.left=Math.max(8,Math.min(box.left,innerWidth-idTooltip.offsetWidth-8))+'px';
  idTooltip.style.top=(box.bottom+5+idTooltip.offsetHeight<=innerHeight?box.bottom+5:Math.max(8,box.top-idTooltip.offsetHeight-5))+'px';
}
async function copyIdentity(button){
  const id=identityValue(button);
  if(!id)return;
  let feedback='已复制 ID';
  try{await navigator.clipboard.writeText(id);}catch{feedback='复制 ID 失败';}
  announce(feedback);
  if(button.matches(':focus,:hover'))showIdentity(button,feedback);
}
for(const type of ['pointerover','focusin'])document.addEventListener(type,event=>{
  const button=event.target.closest('[data-copy-task]');
  if(button&&idTooltipTrigger!==button)showIdentity(button);
});
document.addEventListener('pointerout',event=>{
  const button=event.target.closest('[data-copy-task]');
  if(button===idTooltipTrigger&&button&&!button.contains(event.relatedTarget)&&button!==document.activeElement)hideIdentity();
});
document.addEventListener('focusout',event=>{
  if(event.target===idTooltipTrigger&&!idTooltipTrigger.matches(':hover'))hideIdentity();
});
window.addEventListener('scroll',()=>{if(idTooltipTrigger)hideIdentity();},true);

let technicalTrigger=null;
function openRuntimeTechnical(trigger){
  const keys=[['task',trigger.dataset.techTask],['assignment',trigger.dataset.techAssignment],['call',trigger.dataset.techCall],['stage',trigger.dataset.techStage]];
  const entry=keys.find(([,value])=>value!==undefined);
  if(!entry)return false;
  const [kind,key]=entry;
  const item=kind==='task'||kind==='assignment'?data.tasks.find(task=>task.uiIndex===Number(key)):kind==='call'?data.calls.find(call=>call.uiIndex===Number(key)):
    activeWorkflow().stages.find(stage=>stage.id===key);
  if(!item)return false;
  hideIdentity();technicalTrigger=trigger;
  $('runtime-technical-title').textContent=kind==='assignment'?'派单指令':item.name??'调用技术详情';
  $('runtime-technical-content').innerHTML=runtimeTechnicalMarkup(kind,item,data);
  technicalDialog.showModal();
  return true;
}
technicalDialog.addEventListener('close',()=>{
  $('runtime-technical-content').replaceChildren();
  const focus=technicalTrigger?.isConnected?technicalTrigger:document.querySelector('#workflow-graph [aria-pressed=true]');
  focus?.focus({preventScroll:true});technicalTrigger=null;
});
function activeWorkflow(){
  const altium=workflowMachine==='altium';
  const snapshot=altium?data.altium:data.snapshot;
  const tasks=liveMode&&snapshot?data.tasks.filter(task=>task.cluster_id===snapshot.source_id):[];
  return {tasks,stages:altium?altiumWorkflowStages(snapshot,tasks):workflowStages(workflowDefinition,snapshot,tasks)};
}
function renderWorkflow(){
  const source=workflowMachine==='altium'?altiumObservation:observation;
  $('workflow-source').innerHTML=runtimeStatusMarkup(source,source.snapshot?.machine.name);
  const {stages,tasks}=activeWorkflow();
  const selectedStage=stages.find(stage=>stage.id===workflowSelections[workflowMachine])??stages[0];
  const graphMarkup=selectedStage?workflowDiagram(stages,selectedStage.id,workflowCompact.matches?3:5):'<p class="workflow-empty">等待 Altium 阶段数据</p>';
  if(graphMarkup!==workflowGraphMarkup){
    const focusStage=document.activeElement?.dataset.workflowStage;
    workflowGraph.innerHTML=graphMarkup;workflowGraphMarkup=graphMarkup;
    if(focusStage)workflowGraph.querySelector(`[data-workflow-stage="${focusStage}"]`)?.focus({preventScroll:true});
  }
  const detailMarkup=workflowDetail(selectedStage,tasks);
  if(detailMarkup!==workflowDetailMarkup){workflowPane.innerHTML=detailMarkup;workflowDetailMarkup=detailMarkup;}
  if(idTooltipTrigger&&!idTooltipTrigger.isConnected)hideIdentity();
}
$('open-workflow').addEventListener('click',()=>{
  renderWorkflow();workflowDialog.showModal();$('open-workflow').setAttribute('aria-expanded','true');
  workflowGraph.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
});
workflowDialog.addEventListener('close',()=>{$('open-workflow').setAttribute('aria-expanded','false');$('open-workflow').focus();});
$('workflow-machines').addEventListener('click',event=>{
  const button=event.target.closest('[data-workflow-machine]');
  if(!button||button.dataset.workflowMachine===workflowMachine)return;
  workflowMachine=button.dataset.workflowMachine;
  $('workflow-machines').querySelectorAll('button').forEach(item=>item.setAttribute('aria-pressed',item===button));
  workflowPane.scrollTop=0;workflowGraph.parentElement.scrollTop=0;renderWorkflow();
});
workflowGraph.addEventListener('click',event=>{
  const selection=event.target.closest('[data-workflow-stage]')?.dataset.workflowStage;
  if(selection){workflowSelections[workflowMachine]=selection;workflowPane.scrollTop=0;renderWorkflow();}
});
workflowCompact.addEventListener('change',()=>{if(workflowDialog.open)renderWorkflow();});

function updateRuntime(){
  const markup=altiumObservation?
    `<span class="runtime-source-item"><b>VASP</b>${runtimeStatusMarkup(observation,observation.snapshot?.machine.name)}</span>`+
    `<span class="runtime-source-item"><a href="http://127.0.0.1:8765/" title="打开 Altium 项目进度">Altium</a>${runtimeStatusMarkup(altiumObservation,'zy-windows-01')}</span>`:
    runtimeStatusMarkup(observation);
  const status=$('runtime-source');status.hidden=false;
  if(status.innerHTML!==markup)status.innerHTML=markup;
  if(workflowDialog.open)renderWorkflow();
}
function applyRuntimeObservation(){
  if(activePointer!==null){runtimeDeferred=true;return;}
  runtimeDeferred=false;
  const snapshot=observation.snapshot;
  const altium=altiumObservation?.snapshot;
  const key=snapshot?JSON.stringify({...snapshot,at:null}):null;
  const altiumKey=altium?JSON.stringify({...altium,at:null}):null;
  if(key!==fleetKey||altiumKey!==altiumFleetKey){
    if(snapshot?.source_id!==data.sourceId){selected=null;pending=data.sourceId?null:'fit';savedCamera=null;}
    if(altium?.source_id!==data.altium?.source_id&&!selected)pending='fit';
    data=runtimeFleet(snapshot,workflowDefinition,altium);fleetKey=key;altiumFleetKey=altiumKey;render();
  }else if(observation.status==='live'&&Date.parse(snapshot?.at)>Date.parse(data.snapshot?.at)||
    altiumObservation?.status==='live'&&Date.parse(altium?.at)>Date.parse(data.altium?.at)){
    data.snapshot=snapshot;data.altium=altium;
    if(metricsOpen&&$('chart-range').value!=='all')renderRuntimeChart(true);
  }
  updateRuntime();
}
async function refreshRuntime(){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),4500);
  const request=path=>fetch(path,{cache:'no-store',signal:controller.signal});
  [observation,altiumObservation]=await Promise.all([
    fetchRuntime(()=>request('/api/runtime'),observation.snapshot),
    altiumEnabled?fetchRuntime(()=>request('/api/runtime/altium'),altiumObservation.snapshot,undefined,altiumSchema):null,
  ]);
  clearTimeout(timeout);
  applyRuntimeObservation();setTimeout(refreshRuntime,5000);
}

render();
if(liveMode){updateRuntime();refreshRuntime();}
