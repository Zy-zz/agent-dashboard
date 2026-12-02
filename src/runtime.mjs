import {rectanglePort,edgeArrowMarker} from './layout.mjs';

export const runtimeSchema = 'vasp-dashboard-runtime-v1';
export const altiumSchema = 'altium-dashboard-runtime-v1';
export const enviSchema = 'envi-dashboard-runtime-v1';
export const tecplotSchema = 'tecplot-dashboard-runtime-v1';
export const oss4Schema = 'oss4-dashboard-runtime-v1';
export const enviMachineId = 'a2a:crucible-win-17';
const staleMs = 30_000;
const healthLabels = {loading:'正在连接',live:'实时',stale:'快照超时',unavailable:'失联',failed:'状态异常',demo:'静态示例'};
const errorLabels = {
  source_unreachable:'无法读取 Windows 运行时采集源',
  source_http:'Windows 运行时返回 HTTP 错误',
  source_invalid:'Windows 快照格式不匹配',
  source_too_large:'Windows 原始快照超过采集大小上限',
  source_stale:'Windows 快照时间已过期',
  source_stopped:'已停止，显示历史快照',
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
const gateLabels = {passed:'已验收',failed:'验收失败',unknown:'验收未知',planned:'计划中',verified:'已验证',
  accepted_bounded:'限定验收',repair_in_progress:'整改中',awaiting_dependency:'等待前置验收',
  prerequisite_unpassed:'前置未通过',in_progress:'执行中'};
const roleMarks = {coordination:'lead',discovery:'research','difficulty-strategist':'research','scientific-implementation':'test','dashboard-implementation':'build','independent-review':'verify','kernel-codecs':'test','workstation-ui':'build','rviz2-author':'build','qelectrotech-author':'build','drawio-author':'build','itksnap-author':'build'};
const enviRoleNames = {coordination:'统筹与验收',discovery:'原版取证','difficulty-strategist':'难度策略官 · 方向与压分','kernel-codecs':'计算内核与格式','workstation-ui':'工作站界面','independent-review':'独立审查','rviz2-author':'RViz 2 · 多模态/2D↔3D','qelectrotech-author':'QElectroTech · 跨页/多路','drawio-author':'draw.io · 异构合并','itksnap-author':'ITK-SNAP · 3/4D几何'};
const roleLabels = {idle:'空闲',running:'运行中',submitted:'已提交',completed:'CLI 已完成',failed:'失败',blocked:'受阻',canceled:'已取消',unknown:'未知'};
const usageLabels = {input_tokens:'输入',cached_input_tokens:'缓存读取（含于输入）',output_tokens:'输出',reasoning_output_tokens:'推理（含于输出）',cache_write_input_tokens:'缓存写入'};
const peerPattern = /^(?:governor|worker-[0-9]{2})$/;
const taskPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hostPattern = /^zy-[a-z0-9-]{1,20}-[0-9]{2}$/;
const runPattern = /^vasp-personal(?:-[a-z0-9-]{1,24})?$/;
const altiumPhasePattern = /^P(?:[0-9]|1[0-7])$/;
const assignmentCharLimit = 16_000;
const assignmentReference = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{16,}|\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/gi;
const assignmentShortReference = /((?:\b(?:commit|rev(?:ision)?|hash|sha(?:-?(?:1|256))?|head|baseline|ref(?:erence)?|git(?:[ \t]+(?:show|checkout))?)\b|提交(?:号|哈希)?|基线)[- \t:：=\/#(\[]*[\x60'"]?)[0-9a-f]{7,15}\b/gi;
const assignmentDiffReference = /(\bgit[ \t]+diff[ \t]+[\x60'"]?)[0-9a-f]{7,64}(?:(\.{2,3}|[ \t]+)[0-9a-f]{7,64})?(?![\w\/\\-]|\.[\w.])/gi;
const assignmentEvidenceLog = /((?:^|[^\w.-])mac-(?:check|collector)-)[0-9a-f]{7,15}(?=\.log\b(?![.-]\w))/gi;
const assignmentEvidenceJson = /((?:^|[^\w.-])(?:mac-(?:browser-candidate|live-token-proof|final-proof)|candidate|proof)-)[0-9a-f]{7,15}(?=\.json\b(?![.-]\w))/gi;
const omittedAssignmentReference = '[技术引用省略]';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const has = (record, key) => Object.hasOwn(record, key);
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const localTime = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const localDateTime = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function clock(value){
  if(!stamp(value))return '时间未知';
  const date=new Date(value),day=date.toDateString()===new Date().toDateString();
  return `<time datetime="${esc(value)}" title="${esc(localDateTime.format(date))}">${esc((day?localTime:localDateTime).format(date))}</time>`;
}

export const runtimeRateLabel = 'TPS';
const usageProvenance = {new_session:'新会话用量',session_delta:'会话累计差值',live_session:'实时新会话用量',live_delta:'实时会话累计差值',observed_response:'已观测响应'};
const rateBasis = '已完成/实时回执的可归因输出 ÷ 调用区间的并集时长（含工具与等待）';
const costBasis = 'API 等值 USD 估算 · ChatGPT 实付未知';
const invalidLabelChar = /[^A-Za-z0-9\u3400-\u9fff .,+!?\-—，。！？、；：（）「」《》·]/u;
const privateLabel = /\b(?:token|secret|password|cookie|bearer|authorization|credential|api[ -]?key|private[ -]?key)\b|[A-Za-z0-9-]{24,}|密码|密钥|凭据|口令/iu;
const legacyP0Names = {
  'governor:coordination:4e870e13-1e90-4bc1-9f48-dd76ccd8810d':'统筹运行环境与看板接入',
  'governor:coordination:3d5170dd-81fa-4a95-a53a-efdc00c39570':'安排总流程布局修正',
  'governor:coordination:df829976-47df-413e-998f-e0cd1c8d0398':'组织 P0 独立复核',
  'governor:coordination:b0d03584-0ae3-458c-b1a3-4651f21d9172':'安排看板交互与用量维护',
  'worker-01:implementation:d109fa5f-67ca-4fc2-b7e7-e0685545744c':'整理运行流程、取证和交接记录',
  'worker-03:implementation:3676cd87-639b-4dcb-9bf7-fe58b7e2d77c':'接入 Windows 实时看板',
  'worker-03:implementation:ffc5d3cd-09cd-40e1-84cd-6b8500732c7b':'稳定总流程详情布局',
  'worker-03:implementation:782accd4-9f38-4935-82aa-803467212a16':'改进看板手势、用量、任务显示和箭头',
  'worker-03:implementation:cb239f3d-84fa-46b4-b617-3f231ae96efc':'稳定画布交互并显示原始派单',
};

function safeDisplay(value, limit){
  if(typeof value!=='string'||value.length>limit)return null;
  const text=value.trim();
  return !invalidLabelChar.test(value)&&!privateLabel.test(text)&&text?text:null;
}

function validCount(value){return Number.isSafeInteger(value)&&value>=0;}
const countLabel = value => validCount(value) ? value.toLocaleString('zh-CN') : '未知';
export const runtimeRateValue = rate => Number.isFinite(rate) ? rate.toFixed(1) : '未知';
const estimateFormat = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:6});
const estimateAmount = usd => usd>0&&usd<.000001?'$'+usd.toExponential(2):estimateFormat.format(usd);

function callUsage(call){
  return has(usageProvenance,call?.attribution?.basis) ? call.attribution : null;
}

function callInterval(call){
  const usage=callUsage(call),output=usage?.tokens?.output_tokens,elapsed=usage?.elapsed_ms;
  const start=Date.parse(call?.started_at),end=Date.parse(call?.finished_at??call?.observed_at);
  if(!validCount(output)||!validCount(elapsed)||elapsed===0||!(end>start)||elapsed<(end-start)-1)return null;
  const effectiveStart=Math.min(start,end-elapsed);
  return {start:effectiveStart,end,output};
}

export function runtimeCallRate(call){
  const interval=callInterval(call);
  return interval?interval.output*1000/(interval.end-interval.start):null;
}

function callEstimate(call){
  const usd=call?.estimated_usd,tokens=callUsage(call)?.tokens;
  if(!Number.isFinite(usd)||usd<0)return null;
  if(call.altium_response)return usd;
  if(typeof call?.verified_model!=='string'||!validCount(tokens?.input_tokens)||
    !validCount(tokens?.output_tokens)||!validCount(tokens?.cached_input_tokens)||tokens.cached_input_tokens>tokens.input_tokens)return null;
  return usd;
}

function uniqueRuntimeCalls(calls){
  const byRef=new Map();
  for(const call of calls){
    const prior=byRef.get(call.reference);
    if(!prior||(!prior.finished_at&&call.finished_at))byRef.set(call.reference,call);
  }
  return [...byRef.values()];
}

function receiptTotals(){
  return {count:0,measured:0,priced:0,output:0,elapsed:0,intervals:[],usd:0};
}

function addReceipt(totals,call){
  totals.count++;
  const usd=callEstimate(call);
  if(usd!==null){totals.usd+=usd;totals.priced++;}
  const interval=callInterval(call);
  if(!interval)return;
  // Receipts are ordered by end time. Coalesce prior intervals from the right.
  const {end,output}=interval, intervals=totals.intervals;
  let {start}=interval;
  while(intervals.length&&intervals.at(-1).end>=start){
    const prior=intervals.pop();
    start=Math.min(start,prior.start);
    totals.elapsed-=prior.end-prior.start;
  }
  intervals.push({start,end});
  totals.elapsed+=end-start;
  totals.output+=output;
  totals.measured++;
}

function receiptStats(totals){
  const {count,measured,priced,output,elapsed,usd}=totals;
  return {count,measured,priced,
    rate:measured&&validCount(output)&&validCount(elapsed)?output*1000/elapsed:null,
    cost:priced&&Number.isFinite(usd)?usd:null};
}

export function runtimeUsageStats(calls){
  const totals=receiptTotals();
  const counts=Object.fromEntries(Object.keys(usageLabels).map(key=>[key,{count:0,total:null}]));
  const ordered=uniqueRuntimeCalls(calls)
    .map(call=>({call,end:Date.parse(call.finished_at??call.observed_at)||0}))
    .sort((a,b)=>a.end-b.end);
  for(const {call} of ordered){
    addReceipt(totals,call);
    const usage=callUsage(call);
    for(const [key,metric] of Object.entries(counts)){
      const value=usage?.tokens?.[key];
      if(validCount(value)){metric.total=(metric.count?metric.total:0)+value;metric.count++;}
    }
  }
  for(const metric of Object.values(counts)){if(!validCount(metric.total))metric.total=null;}
  return {...receiptStats(totals),counts};
}

export function runtimeChartSeries(calls, minutes=null, now=Date.now()){
  const since=minutes===null?-Infinity:now-minutes*60_000;
  return uniqueRuntimeCalls(calls).map(call=>{
    const at=call.finished_at??call.observed_at??call.started_at;
    const time=Date.parse(at);
    return {call,at,time,bucket:call.altium_response?Math.floor(time/60_000)*60_000:time,rate:runtimeCallRate(call)};
  }).filter(point=>point.time>=since).sort((a,b)=>a.time-b.time);
}

function countsMarkup(tokens){
  const short={input_tokens:'输入',cached_input_tokens:'缓存读取',output_tokens:'输出',reasoning_output_tokens:'推理',cache_write_input_tokens:'缓存写入'};
  return Object.entries(usageLabels).map(([key,label])=>
    `<span title="${label}">${short[key]} <b>${countLabel(tokens?.[key])}</b></span>`).join('');
}

export function runtimeUsageReadout(stats,pricing){
  const altium=pricing?.source==='altium_responses';
  const unit=altium?'条响应':'条回执';
  const updated=pricing?.catalog_updated_ms;
  const priceTime=Number.isSafeInteger(updated)&&updated>=0&&updated<=8_640_000_000_000_000
    ?' · 价表更新 '+new Date(updated).toISOString():' · 价表更新时间未知';
  const estimated=Number.isFinite(stats.cost);
  return {rate:runtimeRateValue(stats.rate),
    cost:estimated?(stats.priced<stats.count?'部分 ':'≈ ')+estimateAmount(stats.cost):'未知',
    coverage:`${stats.measured}/${stats.count} TPS · ${stats.priced}/${stats.count} Cost`,
    rateTitle:`${altium?'已计时响应的输出 ÷ 匹配响应区间的并集时长':rateBasis} · ${stats.measured}/${stats.count} ${unit} · 完成后更新`+
      (Number.isFinite(stats.rate)?` · ${stats.rate} tok/s`:''),
    costTitle:`${costBasis} · ${altium?'Altium 源看板逐响应报价':pricing?.source==='flowline_local_plist'?'Flowline 本地价表'+priceTime:'Flowline 价表不可用'} · ${stats.priced}/${stats.count} 条可估算`+
      (estimated?` · USD ${stats.cost}`:'')};
}

function observationGap(call){
  if(!call)return '暂无已结束调用';
  if(call.usage_gap==='unattributed')return '会话累计值缺少可比较基线';
  if(!callUsage(call))return '回执未提供可归因用量';
  if(runtimeCallRate(call)===null)return '缺少输出计数或有效调用区间';
  return null;
}

const runtimePeerColors = {governor:'#A9C1FA','worker-01':'#61C6A1','worker-02':'#E5B662','worker-03':'#C9A4EF','worker-04':'#EC8FA4','worker-05':'#F28C52'};
export function runtimeChartChoices(roles){
  return [{id:'all',name:'全部',color:'#E8DAC4'},{id:'agents',name:'各 Agent',color:null},
    ...roles.map(role=>({id:role.peer,name:role.name,color:runtimePeerColors[role.peer]??'#9FCCD3'}))];
}

function runtimeTimeline(series,receipts){
  const totals=receiptTotals(),points=[];
  for(let index=0;index<receipts.length;){
    const first=receipts[index],previousMeasured=totals.measured,previousPriced=totals.priced;
    let last=first;
    do{
      last=receipts[index++];
      addReceipt(totals,last.call);
    }while(receipts[index]?.bucket===first.bucket);
    const stats=receiptStats(totals);
    points.push({...stats,at:last.at,time:first.bucket,name:series.name,key:series.id+':'+last.call.reference,
      rate:stats.measured===previousMeasured?null:stats.rate,
      cost:stats.priced===previousPriced?null:stats.cost});
  }
  return {...series,points};
}

export function runtimeChartTracks(receipts,roles,scope){
  const choices=runtimeChartChoices(roles);
  if(scope==='agents')return choices.slice(2).map(series=>
    runtimeTimeline(series,receipts.filter(point=>point.call.peer===series.id)));
  const series=choices.find(item=>item.id===scope)??choices[0];
  return [runtimeTimeline(series,series.id==='all'?receipts:receipts.filter(point=>point.call.peer===series.id))];
}

export function runtimePointLabel(point,pricing){
  const readout=runtimeUsageReadout(point,pricing);
  return `${point.name} · ${point.at} · TPS ${readout.rate} · Cost ${readout.cost}\n${readout.rateTitle}\n${readout.costTitle}`;
}

export function runtimeChartPlot(tracks,width,pricing){
  const points=tracks.flatMap(track=>track.points);
  if(!points.length)return {points,markup:pricing?.source==='altium_responses'?'暂无区间响应记录':'暂无区间调用回执'};
  const descriptions=points.map(point=>esc(runtimePointLabel(point,pricing)));
  const metrics=[['rate','TPS',25,72],['cost','Cost',110,157]].map(([field,label,top,bottom])=>{
    const max=points.reduce((value,point)=>Math.max(value,point[field]??0),0);
    const known=points.some(point=>point[field]!==null);
    const maxLabel=known?(field==='rate'?runtimeRateValue(max):estimateAmount(max)):'未知';
    return {field,label,top,bottom,max,known,maxLabel};
  });
  const left=Math.max(76,12+Math.max(...metrics.map(metric=>metric.maxLabel.length))*6),right=width-12,height=186;
  const first=points.reduce((time,point)=>Math.min(time,point.time),Infinity);
  const last=points.reduce((time,point)=>Math.max(time,point.time),-Infinity);
  const x=point=>first===last?(left+right)/2:left+(right-left)*(point.time-first)/(last-first);
  let svg='',hits='';
  for(const {field,label,top,bottom,max,known,maxLabel} of metrics){
    const y=value=>value===null?bottom+7:bottom-value/(max||1)*(bottom-top);
    svg+=`<text x="8" y="${top-13}" class="chart-axis" data-axis-label="${field}">${label}</text>`+
      `<text x="${left-6}" y="${top+4}" text-anchor="end" class="chart-axis" data-axis-max="${field}">${maxLabel}</text>`+
      `<line x1="${left}" x2="${right}" y1="${bottom}" y2="${bottom}" class="chart-grid"/>`;
    if(!known)continue;
    let index=0;
    for(const track of tracks){
      let path='',connect=false,marks='';
      for(const point of track.points){
        const value=point[field],px=x(point),py=y(value);
        if(value!==null)path+=(connect?' L':' M')+px+','+py;
        connect=value!==null;
        const contributing=field==='rate'?point.measured:point.priced;
        const style=value===null?'gap':contributing<point.count?'partial':'point';
        const description=descriptions[index];
        marks+=`<circle cx="${px}" cy="${py}" r="3.4" stroke="${track.color}" class="runtime-chart-${style}"><title>${description}</title></circle>`;
        hits+=`<button type="button" class="runtime-chart-hit" data-chart-point="${index++}"${field==='cost'&&metrics[0].known?' tabindex="-1"':''} style="left:${px-7}px;top:${py-7}px" aria-label="${description}" title="${description}"></button>`;
      }
      if(path)svg+=`<path d="${path.trim()}" stroke="${track.color}" class="runtime-chart-line"/>`;
      svg+=marks;
    }
  }
  const tick=time=>esc(localTime.format(new Date(time)));
  svg+=`<text x="${left}" y="181" class="chart-axis">${tick(first)}</text>`+
    (first!==last?`<text x="${right}" y="181" text-anchor="end" class="chart-axis">${tick(last)}</text>`:'');
  return {points,markup:`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="按已完成回执累计的 TPS 与估算 Cost"><title>TPS · Cost</title>${svg}</svg>${hits}`};
}

function validRuntimeSnapshot(snapshot, schema) {
  if (!snapshot || !stamp(snapshot.at) || typeof snapshot.run_id!=='string') return false;
  const altium=schema===altiumSchema;
  const envi=schema===enviSchema||schema===tecplotSchema||schema===oss4Schema;
  const name=snapshot.machine?.name;
  const expectedName = schema===tecplotSchema?'CRUCIBLE-WIN-22':schema===oss4Schema?'CRUCIBLE-DEVVM-222':'CRUCIBLE-WIN-17';
  const expectedRun = schema===tecplotSchema?'tecplot-personal':schema===oss4Schema?'oss4-harbor':'envi-personal';
  if(envi ? name!==expectedName||snapshot.run_id!==expectedRun :
    !hostPattern.test(name)||(altium ? name!=='zy-windows-01'||!snapshot.run_id.startsWith('altium-personal-')||!taskPattern.test(snapshot.run_id.slice('altium-personal-'.length))
      : !runPattern.test(snapshot.run_id)))return false;
  const machineId = envi?'a2a:'+name.toLowerCase():`a2a:${name}`;
  return snapshot.machine?.id === machineId && snapshot.source_id === `${machineId}:${snapshot.run_id}` &&
    Array.isArray(snapshot.agents) && snapshot.agents.some(agent => agent?.id === 'governor') &&
    snapshot.agents.every(agent => peerPattern.test(agent?.id)) &&
    Array.isArray(snapshot.tasks) && snapshot.tasks.every(task => taskPattern.test(task?.id) && peerPattern.test(task.owner) && Array.isArray(task.artifact_ids)) &&
    Array.isArray(snapshot.invocations) && snapshot.invocations.every(call => peerPattern.test(call?.peer) && taskPattern.test(call.task_id) && stamp(call.started_at) && typeof call.reference==='string' && Array.isArray(call.usage)) &&
    snapshot.gates && (envi ? validEnviStages(snapshot) : altium ? snapshot.invocations.length===0 &&
      Object.entries(snapshot.gates).every(([id,gate])=>altiumPhasePattern.test(id)&&gate&&has(gateLabels,gate.decision)&&Array.isArray(gate.evidence)) :
      Array.from({length:13}, (_, i) => snapshot.gates[`P${i}`]).every(gate => gate && has(gateLabels, gate.decision) && Array.isArray(gate.evidence)));
}

function validEnviStages({workflow,gates,groups,active_group_id}){
  const stagesOk=Array.isArray(workflow)&&workflow.length>=2&&Object.keys(gates).length===workflow.length&&workflow.every((stage,index)=>{
    const id=`M${index}`;
    const gate=gates[id];
    const priorIds=Array.from({length:index},(_,i)=>`M${i}`);
    const depsOk=Array.isArray(stage?.depends)&&(index===0?stage.depends.length===0:
      stage.depends.length>=1&&new Set(stage.depends).size===stage.depends.length&&stage.depends.every(dep=>priorIds.includes(dep)));
    return stage?.id===id&&typeof stage.name==='string'&&typeof stage.phase==='string'&&typeof stage.criterion==='string'&&
      typeof stage.authorized==='boolean'&&depsOk&&
      ['unknown','passed','failed'].includes(gate?.decision)&&Array.isArray(gate?.evidence)&&
      (gate.decision!=='passed'||stamp(gate.at)&&gate.evidence.length>0&&stage.depends.every(dep=>gates[dep]?.decision==='passed'));
  });
  if(!stagesOk)return false;
  if(groups===undefined)return active_group_id===undefined||active_group_id===null;
  if(!Array.isArray(groups)||!groups.length)return false;
  const ids=new Set();
  for(const g of groups){
    if(!g||typeof g.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,39}$/.test(g.id)||ids.has(g.id))return false;
    if(typeof g.name!=='string'||!['active','completed','archived'].includes(g.status)||!stamp(g.created_at))return false;
    if(!Array.isArray(g.stages)||!g.stages.length||!Array.isArray(g.peers)||!g.peers.length)return false;
    ids.add(g.id);
  }
  return active_group_id===undefined||active_group_id===null||ids.has(active_group_id);
}

export function runtimeObservation(state, previous = null, now = Date.now(), schema=runtimeSchema) {
  if (state === undefined) return {status:'unavailable',error:'dashboard_unreachable',checked_at:null,snapshot:previous};
  const valid = state?.schema === schema && ['live','stale','unavailable','failed'].includes(state.status) &&
    (state.snapshot === null || validRuntimeSnapshot(state.snapshot,schema)) &&
    (state.snapshot !== null || ['unavailable','failed'].includes(state.status));
  if (!valid) return {status:'failed',error:'state_invalid',checked_at:null,snapshot:previous};
  const observation = {status:state.status,error:state.error,checked_at:state.checked_at,snapshot:state.snapshot ?? previous};
  if (observation.status !== 'live') return observation;
  const age = now - Date.parse(observation.snapshot.at);
  const maxAge=schema===altiumSchema?180_000:staleMs;
  if (age > maxAge) return {...observation,status:'stale',error:'source_stale'};
  if (age < -staleMs) return {...observation,status:'stale',error:'source_clock'};
  if (stamp(observation.checked_at) && now - Date.parse(observation.checked_at) > maxAge) {
    return {...observation,status:'stale',error:'collector_stale'};
  }
  return observation;
}

export async function fetchRuntime(fetcher, previous, now, schema=runtimeSchema) {
  let response;
  try {
    response = await fetcher();
  } catch {
    return runtimeObservation(undefined, previous, now);
  }
  if (!response.ok && response.status !== 503) return {status:'failed',error:'dashboard_http',checked_at:null,snapshot:previous};
  try {
    const observation = runtimeObservation(await response.json(), previous, now, schema);
    if (response.status === 503 && ['live','stale'].includes(observation.status)) {
      return {status:'failed',error:'state_invalid',checked_at:null,snapshot:previous};
    }
    return observation;
  } catch {
    return runtimeObservation(null, previous, now);
  }
}

export function runtimeConnection(observation = {}) {
  const {status = 'unavailable', error, snapshot} = observation || {};
  const stopped = error === 'source_stopped';
  const historical = !['live', 'demo'].includes(status);
  const label = stopped ? '已停止' : error === 'source_clock' ? '时间异常'
    : error === 'collector_stale' ? '采集失联' : has(healthLabels, status) ? healthLabels[status] : healthLabels.failed;
  const lastSeen = stamp(snapshot?.at) ? localDateTime.format(new Date(snapshot.at)) : null;
  return {
    status: stopped ? 'stopped' : status, label, historical,
    attention: historical && !stopped && status !== 'loading',
    detail: [has(errorLabels, error) ? errorLabels[error] : '', lastSeen ? `最后观测 ${lastSeen}` : '尚无运行时快照',
      historical && snapshot ? '当前执行状态未确认，显示历史记录' : ''].filter(Boolean).join(' · '),
  };
}

export function runtimeExecutionState(state, connection) {
  return connection?.historical && !['completed', 'failed', 'canceled', 'rejected'].includes(state)
    ? 'unconfirmed' : state;
}

export function runtimeStatusMarkup(observation, source='') {
  const {snapshot,checked_at,status,error} = observation;
  const {label} = runtimeConnection(observation);
  const errorLabel = has(errorLabels, error) ? errorLabels[error] : '';
  const sourceTime = status === 'live' ? '源时间' : '最近快照';
  return `<strong class="source-health ${esc(status)}">${label}</strong>${errorLabel ? `<span>${errorLabel}</span>` : ''}` +
    (snapshot ? `<code title="${esc(snapshot.source_id)}">${esc(source||snapshot.source_id)}</code><span>${sourceTime} ${clock(snapshot.at)}</span>` : '') +
    (checked_at ? `<span>采集时间 ${clock(checked_at)}</span>` : '');
}

function runtimeTaskId(task){return task.task_id??task.id;}

export function runtimeTaskTitle(task, stages=new Map()){
  const author=safeDisplay(task.title,72);
  if(author)return author;
  const known=task.stage==='P0'?legacyP0Names[`${task.owner}:${task.type}:${runtimeTaskId(task)}`]:null;
  if(known)return known;
  if(task.type==='model-proof')return '核验模型与运行配置';
  if(task.type==='callback')return '接收完成回调';
  if(task.stage==='P1'&&task.type==='implementation'&&task.owner==='worker-01')return '盘点 p4vasp 与 VESTA 原版界面';
  const action={implementation:'实施',validation:'验证',review:'独立审查',coordination:'统筹'};
  const name=stages.get(task.stage);
  return name&&action[task.type] ? `${action[task.type]}${name}` : task.stage&&action[task.type] ? `${action[task.type]} ${task.stage} 阶段工作` : '任务名称未提供';
}

function describeTasks(records, definition, offset=0){
  const stages=new Map(definition.map(stage=>[stage.id,stage.name]));
  const recordsById=new Map(records.map(task=>[task.id,task]));
  return records.map((task,uiIndex)=>{
    const source=recordsById.get(task.source_task_id);
    const reviewed=recordsById.get(task.review_of_task_id);
    let name=runtimeTaskTitle(task,stages);
    if(!safeDisplay(task.title,72)){
      if(task.type==='callback'&&source?.owner===task.source_peer&&source)name=`接收「${runtimeTaskTitle(source,stages)}」的回调`;
      if(task.type==='review'&&reviewed?.stage===task.stage&&reviewed)name=`独立审查「${runtimeTaskTitle(reviewed,stages)}」`;
    }
    return {...task,uiIndex:offset+uiIndex,task_id:task.id,name,description:safeDisplay(task.summary,200)};
  });
}

function roleState(tasks){
  const active=['working','submitted','input-required'].map(state=>tasks.find(task=>task.state===state)).find(Boolean);
  const current=active??tasks[0];
  const states={working:'running',submitted:'submitted',completed:'completed',failed:'failed',canceled:'canceled','input-required':'blocked',rejected:'failed'};
  return {state:current?(has(states,current.state)?states[current.state]:'unknown'):'idle',task:current?.name??'暂无任务'};
}

export function runtimeFleet(snapshot, definition=[], altium=null, envi=null, tecplot=null, oss4=null){
  const data={mode:'runtime',sourceId:snapshot?.source_id??oss4?.source_id,meta:{code:snapshot?.run_id??oss4?.run_id??envi?.run_id??(altium?'Altium':'VASP')},
    machines:[],clusters:[],roles:[],agents:[],tasks:[],calls:[],edges:[],snapshot,altium,envi,tecplot,oss4,workflow:definition,
    altiumCalls:(altium?.responses??[]).map((response,index)=>({
      altium_response:true,peer:response.peer,reference:`${response.peer}:${response.at}:${index}`,
      started_at:response.start,finished_at:response.at,estimated_usd:response.usd,
      ...(response.group_id?{group_id:response.group_id}:{}),
      attribution:{basis:'observed_response',elapsed_ms:Date.parse(response.at)-Date.parse(response.start),
        tokens:{output_tokens:response.output_tokens}},
    }))};
  if(snapshot)appendRuntime(data,snapshot,definition,'vasp');
  if(altium)appendRuntime(data,altium,altium.phases??[],'altium');
  if(envi)appendRuntime(data,envi,envi.workflow,'envi');
  if(tecplot)appendRuntime(data,tecplot,tecplot.workflow,'tecplot');
  if(oss4)appendRuntime(data,oss4,oss4.workflow,'oss4');
  return data;
}

function appendRuntime(data,snapshot,definition,kind){
  const machine={...snapshot.machine,status:'online',os:snapshot.machine.os??'系统未知'};
  const source=snapshot.source_id;
  const cluster={id:source,machine_id:machine.id,name:{vasp:'VASP 个人复刻',altium:'Altium Personal',envi:'ENVI 个人复刻',tecplot:'Tecplot 个人复刻',oss4:'OSS4 222 出题与难度评测'}[kind],runtime:kind==='altium'?'A2A':`A2A ${snapshot.protocol}`,run_id:snapshot.run_id};
  const roleId=peer=>`${source}:role:${peer}`;
  if(!data.machines.some(item=>item.id===machine.id))data.machines.push(machine);
  data.clusters.push(cluster);
  const receipts=uniqueRuntimeCalls(snapshot.invocations).map((call,uiIndex)=>({...call,uiIndex:data.calls.length+uiIndex,cluster_id:cluster.id}));
  const records=describeTasks(snapshot.tasks,definition,data.tasks.length).sort((a,b)=>String(b.updated_at??'').localeCompare(String(a.updated_at??''))).map(task=>({
    ...task,id:`${source}:task:${task.id}`,role:roleId(task.owner),cluster_id:cluster.id,run_id:snapshot.run_id,
  }));
  data.calls.push(...receipts);
  data.tasks.push(...records);
  for(const peer of snapshot.agents){
    const id=roleId(peer.id);
    const tasks=records.filter(task=>task.owner===peer.id);
    const calls=receipts.filter(call=>call.peer===peer.id)
      .map(call=>({call,start:Date.parse(call.started_at)||0}))
      .sort((a,b)=>b.start-a.start)
      .map(item=>item.call);
    const state=roleState(tasks);
    data.roles.push({
      id,peer:peer.id,name:peer.id,initial:peer.id==='governor'?'G':peer.id.slice(-2),
      brief:((kind==='envi'||kind==='tecplot'||kind==='oss4')&&has(enviRoleNames,peer.role)?enviRoleNames[peer.role]:peer.role)??'职责未知',kind:has(roleMarks,peer.role)?roleMarks[peer.role]:'build',
      runtime:cluster.runtime,machine_id:machine.id,cluster_id:cluster.id,calls,tasks,...state,
      ...(kind==='vasp'?{}:{[kind]:peer,sourceId:source}),
    });
    data.agents.push({id:`${source}:agent:${peer.id}`,role_id:id,alias:peer.id,state:state.state,machine_id:machine.id,cluster_id:cluster.id});
  }
  const peers=new Set(snapshot.agents.map(peer=>peer.id));
  const links=new Map();
  for(const task of [...records].reverse()){
    if(task.source_peer===task.owner||!peers.has(task.source_peer)||!peers.has(task.owner))continue;
    const callback=task.type==='callback';
    const kind=callback?'message':'delegates';
    const key=`${task.source_peer}:${task.owner}:${kind}`;
    links.set(key,{from:roleId(task.source_peer),to:roleId(task.owner),kind,label:callback?'完成回调':'任务分派',feedback:callback,taskName:task.name});
  }
  data.edges.push(...links.values());
}

function callbackReceipt(task,tasks){
  return tasks.find(candidate=>candidate.type==='callback'&&candidate.owner===task.callback_peer&&
    candidate.source_peer===task.owner&&candidate.source_task_id===runtimeTaskId(task));
}

export function callbackSummary(task,tasks){
  if(!task.callback_peer)return null;
  const target=callbackReceipt(task,tasks);
  if(target)return `${task.callback_peer} · ${target.name??runtimeTaskTitle(target)} · ${has(cliLabels,target.state)?cliLabels[target.state]:cliLabels.unknown}`;
  const status=['submitted','working','input-required'].includes(task.state)?'等待任务结束':'送达状态未知';
  return `${task.callback_peer} · ${status}`;
}
function taskStateMarkup(task) {
  const state = has(cliLabels, task.state) ? task.state : 'unknown';
  return `<span class="task-state ${state === 'working' ? 'running' : state}" title="${state}">${cliLabels[state]}</span>`;
}

const activities={submitted:'等待执行',working:'正在执行，结果待返回',failed:'执行失败',canceled:'已取消',
  'input-required':'等待补充输入',rejected:'执行请求被拒绝',unknown:'执行状态未知'};

function taskActivity(task){
  if(task.state!=='completed')return activities[task.state]??activities.unknown;
  const count=task.artifact_ids.length;
  if(!count)return '本次结果未记录';
  return `${task.type==='review'?'审查':'执行'}回执已登记 · ${count} 份结果引用`;
}

export function runtimeIdentity(kind, task, tasks){
  const value=kind==='task'?runtimeTaskId(task):kind==='source'?task.source_task_id:
    kind==='callback'?runtimeTaskId(callbackReceipt(task,tasks)??{}):null;
  return typeof value==='string'&&taskPattern.test(value)?value:null;
}

function identityButton(kind,task,tasks){
  if(!runtimeIdentity(kind,task,tasks))return '';
  const label={task:'任务 ID',source:'来源任务 ID',callback:'回调任务 ID'}[kind];
  return `<button type="button" class="runtime-id-button" data-copy-task="${task.uiIndex}" data-copy-kind="${kind}" aria-label="复制${label}">`+
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>';
}

export function runtimeAssignment(task,tasks){
  const original=task.type==='callback'?tasks.find(source=>source.type!=='callback'&&runtimeTaskId(source)===task.source_task_id&&
    source.owner===task.source_peer&&source.callback_peer===task.owner):task;
  const assignment=original?.assignment;
  if(typeof assignment?.text!=='string'||!assignment.text.trim()||Array.from(assignment.text).length>assignmentCharLimit)return null;
  return {original,text:assignment.text,redacted:assignment.redacted===true,truncated:assignment.truncated===true};
}

export function assignmentPreview(text){
  const lines=text.split('\n');
  const start=lines.findIndex(line=>line.trim());
  if(start<0)return {text:'',more:false};
  let end=start;
  while(end<lines.length&&end<start+3&&lines[end].trim())end++;
  const excerpt=lines.slice(start,end).join('\n')
    .replace(assignmentDiffReference,(_match,cue,separator)=>
      cue+omittedAssignmentReference+(separator?separator+omittedAssignmentReference:''))
    .replace(assignmentReference,omittedAssignmentReference)
    .replace(assignmentShortReference,'$1'+omittedAssignmentReference)
    .replace(assignmentEvidenceLog,'$1'+omittedAssignmentReference)
    .replace(assignmentEvidenceJson,'$1'+omittedAssignmentReference);
  const paragraph=Array.from(excerpt);
  return {text:paragraph.slice(0,220).join(''),more:paragraph.length>220||lines.slice(end).some(line=>line.trim())};
}

function assignmentNotices(assignment){
  return [assignment.redacted?'含已遮盖内容':'',assignment.truncated?'已截断至 16,000 个字符':''].filter(Boolean).join(' · ');
}

function assignmentCard(task,tasks){
  const assignment=runtimeAssignment(task,tasks);
  if(!assignment)return '<div class="runtime-assignment-unavailable">派单指令不可用</div>';
  const preview=assignmentPreview(assignment.text);
  const label=task.type==='callback'?'关联原派单':'派单指令';
  const author=assignment.original.source_peer??'来源未知';
  const notices=assignmentNotices(assignment);
  return `<div class="runtime-assignment"><b>${label}</b> · ${esc(author)}`+
    (task.type==='callback'?' · '+esc(assignment.original.name):'')+
    `<div class="runtime-assignment-preview">${esc(preview.text)}${preview.more?'…':''}</div>`+
    (notices?`<small>${notices}</small>`:'')+
    `<button type="button" class="runtime-tech-button" data-tech-assignment="${task.uiIndex}">查看派单</button></div>`;
}

function runtimeTaskList(tasks,allTasks){
  if(!tasks.length)return '<p class="runtime-none">暂无已分配任务</p>';
  return `<ul class="runtime-items runtime-task-list">${tasks.map(task=>{
    const source=allTasks.find(item=>runtimeTaskId(item)===task.source_task_id&&item.owner===task.source_peer);
    const callback=callbackSummary(task,allTasks);
    return `<li class="runtime-task-card"><div class="runtime-task-line"><strong>${esc(task.name)}</strong>`+
      identityButton('task',task,allTasks)+taskStateMarkup(task)+'</div>'+
      `<div class="runtime-task-meta"><span>${esc(task.owner)}</span>${clock(task.updated_at)}</div>`+
      `<div class="runtime-task-activity">${taskActivity(task)}</div>`+
      (task.description?`<div class="runtime-authored-summary">${esc(task.description)}</div>`:'')+
      (task.source_peer?`<div class="runtime-task-link"><b>来源</b><span>${esc(task.source_peer)}${source?' · '+esc(source.name):task.source_task_id?' · 来源任务名称未记录':''}</span>${identityButton('source',task,allTasks)}</div>`:'')+
      (callback?`<div class="runtime-task-link"><b>回调</b><span>${esc(callback)}</span>${identityButton('callback',task,allTasks)}</div>`:'')+
      assignmentCard(task,allTasks)+
      `<button type="button" class="runtime-tech-button" data-tech-task="${task.uiIndex}">任务技术详情</button></li>`;
  }).join('')}</ul>`;
}
function callLabel(call){
  if(call?.verified_model)return `${call.verified_model} · ${call.verified_effort??'力度未知'} · 已验证`;
  if(call?.requested_model||call?.requested_effort)return `${call.requested_model??'模型未知'} · ${call.requested_effort??'力度未知'} · 已请求`;
  return '模型与力度未知';
}

function altiumUsage(agent){
  const readout=runtimeUsageReadout({rate:agent.tps,cost:agent.cost_usd,
    count:agent.response_count??0,measured:agent.timed_responses??0,priced:agent.priced_responses??0});
  return {...readout,rateTitle:`Altium 源看板记录 · 已计时 ${agent.timed_responses??'未知'} / ${agent.response_count??'未知'} 次响应`,
    costTitle:`${costBasis} · Altium 源看板价表 · ${agent.priced_responses??'未知'} / ${agent.response_count??'未知'} 次已计价`};
}

function usageProvenanceLabel(call){
  const usage=callUsage(call);
  return usage?`CLI 回执 · ${usageProvenance[usage.basis]}`:observationGap(call);
}

function runtimeCalls(calls,pricing){
  if(!calls.length)return '<p class="runtime-none">暂无调用回执</p>';
  return `<ul class="runtime-items">${calls.map(call=>{
    const usage=callUsage(call),gap=observationGap(call);
    const readout=runtimeUsageReadout(runtimeUsageStats([call]),pricing);
    return `<li><div class="runtime-call-head"><strong>${esc(callLabel(call))}</strong>${clock(call.finished_at??call.started_at)}</div>`+
      `<small title="${esc(gap??'CLI 调用回执')}">${esc(usageProvenanceLabel(call))}</small>`+
      (usage?`<div class="runtime-counts">${countsMarkup(usage.tokens)}</div>`:'')+
      `<div class="runtime-call-metrics">${runtimeMetricsMarkup(readout)}<button class="runtime-tech-button" data-tech-call="${call.uiIndex}">调用详情</button></div></li>`;
  }).join('')}</ul>`;
}

function runtimeMetricsMarkup(readout){
  return `<span title="${esc(readout.rateTitle)}">${runtimeRateLabel} <b>${readout.rate}</b></span>`+
    `<span title="${esc(readout.costTitle)}">Cost <b>${readout.cost}</b></span>`;
}

export function runtimeSummaryMarkup(data){
  if(!data.snapshot)return '';
  const {gates,pricing}=data.snapshot;
  const authorized=data.workflow.filter(stage=>stage.authorized);
  const passed=authorized.filter(stage=>gates[stage.id]?.decision==='passed').length;
  const current=authorized.find(stage=>gates[stage.id]?.decision!=='passed'&&stage.depends.every(id=>gates[id]?.decision==='passed'));
  const tasks=data.tasks.filter(task=>task.cluster_id===data.snapshot.source_id);
  const completed=tasks.filter(task=>task.state==='completed').length;
  const readout=runtimeUsageReadout(runtimeUsageStats(data.calls.filter(call=>call.cluster_id===data.snapshot.source_id)),pricing);
  const stageDetails=current?current.name+' · '+gateLabels[gates[current.id]?.decision??'unknown']:'等待授权阶段';
  return `<span title="${esc(stageDetails)}">当前阶段 <strong>${esc(current?.id??'—')}</strong></span>`+
    `<span class="summary-accepted" title="按流程验收决定计数">验收阶段 <strong>${passed}/${data.workflow.length}</strong></span>`+
    `<span title="已完成 CLI 任务">任务 <strong>${completed}/${tasks.length}</strong></span>${runtimeMetricsMarkup(readout)}`;
}

export function runtimeRoleMarkup(role, data, {expanded, showTasks, related, matched, color}){
  const state=role.state==='completed'?'已完成':roleLabels[role.state];
  const {tasks,altium}=role,replica=role.oss4??role.tecplot??role.envi;
  const pricing=role.oss4?data.oss4?.pricing:role.tecplot?data.tecplot?.pricing:role.envi?data.envi?.pricing:data.snapshot?.pricing;
  const allTasks=data.tasks.filter(task=>task.cluster_id===role.cluster_id);
  const verified=replica?role.calls.find(call=>call.verified_model||call.verified_effort):null;
  const model=replica?`${replica.model??'模型未知'} · ${replica.effort??'力度未知'} · 已请求`:
    altium?(altium.model?[altium.model,altium.effort,altium.model_observed?'已观测':'已配置'].filter(Boolean).join(' · '):'模型未知'):
      callLabel(role.calls.find(call=>call.verified_model||call.requested_model||call.requested_effort));
  const proof=verified?`${verified.verified_model??'模型未知'} · ${verified.verified_effort??'力度未知'}`:'未知 · 暂无回执证明';
  const details=expanded?`<div class="node-inline runtime-node-detail">`+
    `<section class="node-section"><h3 class="node-section-title">任务与回调</h3>${runtimeTaskList(tasks,allTasks)}</section>`+
    (altium?'':`<section class="node-section section-usage"><h3 class="node-section-title">调用与用量</h3>${runtimeCalls(role.calls,pricing)}</section>`)+`</div>`:'';
  const overview=showTasks&&!expanded?`<div class="overview-tasks">${tasks.map(task=>
    `<div class="runtime-overview-task"><button type="button" class="overview-task" data-open-role="${esc(role.id)}"><span class="task-title" title="${esc(task.name)}">${esc(task.name)}</span>${taskStateMarkup(task)}</button>${identityButton('task',task,allTasks)}</div>`).join('')}</div>`:'';
  const readout=altium?altiumUsage(altium):runtimeUsageReadout(runtimeUsageStats(role.calls),pricing);
  return `<article class="flow-node runtime-role state-${role.state} ${showTasks&&!expanded?'tasks-visible':''} ${expanded?'expanded selected':''} ${related?'':'unrelated'} ${matched?'':'search-miss'}" `+
    `data-role-id="${esc(role.id)}" style="--role-accent:${color.accent};--role-line:${color.line}" aria-label="${esc(role.name)} 角色">`+
    `<button class="node-trigger" data-open-role="${esc(role.id)}" aria-expanded="${expanded}" aria-label="${esc(role.name)} 角色详情">`+
    `<div class="node-head" title="拖动标题可移动角色"><span class="role-grip" aria-hidden="true">⋮</span><span class="node-mark">${esc(role.initial)}</span><span class="node-name">${esc(role.name)}</span><span class="node-state ${role.state}" title="${esc(roleLabels[role.state]+' · '+role.brief)}">${state}</span></div>`+
    `<div class="runtime-card-usage">${runtimeMetricsMarkup(readout)}</div>`+
    (expanded?`<div class="runtime-card-model" title="${esc(model)}">模型 <b>${esc(model)}</b></div>`+
      (replica?`<div class="runtime-card-model" title="${esc(proof)}">已验证 <b>${esc(proof)}</b></div><div class="runtime-card-model">${esc(role.brief)}</div>`:''):'')+'</button>'+
    (expanded?'<button class="node-close" data-close-node aria-label="收起角色详情">×</button>'+details:overview)+'</article>';
}

function techFields(fields){
  return `<dl class="runtime-tech-fields">${fields.filter(([,value])=>value).map(([label,value])=>
    `<dt>${label}</dt><dd><code>${esc(value)}</code></dd>`).join('')}</dl>`;
}

export function runtimeTechnicalMarkup(kind, item, data){
  const tasks=data.tasks.filter(task=>task.cluster_id===item.cluster_id);
  if(kind==='assignment'){
    const assignment=runtimeAssignment(item,tasks);
    if(!assignment)return '<p>派单指令不可用</p>';
    const author=assignment.original.source_peer??'来源未知';
    const notices=assignmentNotices(assignment);
    return `<p>派单来源 ${esc(author)} · ${esc(assignment.original.name)} · ${clock(assignment.original.created_at)}</p>`+
      (notices?`<p>${notices}</p>`:'')+
      `<pre class="runtime-assignment-full" tabindex="0"><span>${esc(assignment.text)}</span></pre>`;
  }
  if(kind==='task'){
    const callback=callbackReceipt(item,tasks);
    const calls=data.calls.filter(call=>call.cluster_id===item.cluster_id&&call.task_id===runtimeTaskId(item));
    return techFields([['任务 ID',runtimeTaskId(item)],['来源任务 ID',item.source_task_id],
      ['回调接收任务 ID',callback&&runtimeTaskId(callback)],['被审查任务 ID',item.review_of_task_id],
      ['结果制品 ID',item.artifact_ids.join('\n')],['调用回执',calls.map(call=>call.reference).join('\n')]]);
  }
  if(kind==='call'){
    const usage=callUsage(item);
    const replica=[data.envi,data.tecplot,data.oss4].find(source=>source?.source_id===item.cluster_id);
    const rates=(replica?replica.pricing:data.snapshot?.pricing)?.rates?.[item.verified_model];
    const usd=callEstimate(item);
    return techFields([['调用回执',item.reference],['基线回执',usage?.baseline_reference],
      ...(replica?[
        ['请求模型与力度',`${item.requested_model??'未知'} · ${item.requested_effort??'未知'}`],
        ['验证模型与力度',`${item.verified_model??'未知'} · ${item.verified_effort??'未知'}`],
      ]:[]),
      ['沙箱',item.read_only_verified?'只读已验证':null],
      ['Flowline 输入 / 输出 / 缓存输入（USD/token）',usd!==null&&rates?rates.join(' / '):null],
      ['API 等值 USD 估算',usd===null?null:String(usd)]])+
      (item.usage.length?`<p>CLI 回执中的会话累计字段</p><div class="runtime-counts">${countsMarkup(item.usage.at(-1))}</div>`:'');
  }
  return techFields([['独立审查任务 ID',item.gate?.review_task_id],['证据引用',item.evidence.join('\n')]]);
}
export function workflowStages(definition, snapshot, tasks=describeTasks(snapshot?.tasks??[],definition)) {
  return definition.map(stage => {
    const gate = snapshot?.gates[stage.id] ?? null;
    const stageTasks = tasks.filter(task => task.stage === stage.id);
    const invocations = snapshot?.invocations ?? [];
    const taskIds = new Set(stageTasks.map(runtimeTaskId));
    const evidence = [...new Set([
      ...(gate?.evidence ?? []),
      ...stageTasks.flatMap(task => task.artifact_ids.map(id => `artifact:${id}`)),
      ...invocations.filter(call => taskIds.has(call.task_id)).map(call => call.reference),
    ])];
    return {...stage,gate,status:stage.authorized ? (gate?.decision ?? 'unknown') : 'planned',tasks:stageTasks,evidence};
  });
}

export function altiumWorkflowStages(snapshot,tasks){
  const phases=snapshot?.phases??[];
  const ids=new Set(phases.map(phase=>phase.id));
  return workflowStages(phases.map(({status:reportedStatus,...phase})=>({...phase,reportedStatus,altium:true,phase:'Altium',authorized:true,
    depends:phase.depends.filter(id=>ids.has(id))})),snapshot,tasks)
    .map(({reportedStatus,...stage})=>({...stage,status:stage.gate?.decision==='passed'?'passed':
      reportedStatus!=='unknown'&&has(gateLabels,reportedStatus)?reportedStatus:stage.status}));
}

export function enviWorkflowStages(snapshot,tasks){
  return workflowStages(snapshot?.workflow??[],snapshot,tasks).map(stage=>({
    ...stage,envi:true,status:stage.status!=='unknown'?stage.status:
      stage.depends.some(id=>snapshot.gates[id]?.decision!=='passed')?'awaiting_dependency':
        stage.tasks.some(task=>['submitted','working'].includes(task.state))?'in_progress':stage.status,
  }));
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
    const stageRect=point=>({x:point.x-87,y:point.y-36,width:174,height:72});
    const start=rectanglePort(stageRect(from),dx,dy),end=rectanglePort(stageRect(to),-dx,-dy);
    return `<line data-workflow-edge="${esc(dep)}-${esc(stage.id)}" x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" marker-end="url(#workflow-arrow)"/>`;
  })).join('');
  const nodes = stages.map(stage => {
    const point = points.get(stage.id);
    return `<button class="workflow-node ${stage.status}" data-workflow-stage="${esc(stage.id)}" aria-pressed="${stage.id === selected}" aria-controls="workflow-detail" ` +
      `style="left:${point.x / width * 100}%;top:${point.y}px;width:${87 / columns}%">` +
      `<span><b>${esc(stage.id)}</b><small>${esc(gateLabels[stage.status])}</small></span><strong>${esc(stage.name)}</strong></button>`;
  }).join('');
  return `<div class="workflow-map" style="height:${height}px">` +
    `<svg role="img" aria-label="阶段依赖箭头" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">` +
    `<defs>${edgeArrowMarker('workflow-arrow')}</defs>` +
    `${edges}</svg>${nodes}</div>`;
}

export function workflowDetail(stage, allTasks=[]){
  if(!stage)return '';
  const gate=stage.gate;
  const refs=stage.evidence.length;
  return `<div class="workflow-detail-head"><h3>${esc(stage.id)} ${esc(stage.name)}</h3><span>${esc(stage.phase)} · ${esc(gateLabels[stage.status])}</span></div>`+
    `<div class="workflow-detail-grid"><section>`+
    (stage.criterion?`<h4>验收条件</h4><p>${esc(stage.criterion)}</p>`:'')+
    (!stage.altium||stage.depends.length?`<h4>前置阶段</h4><p>${stage.depends.length?stage.depends.map(esc).join('、'):'无'}</p>`:'')+
    (stage.altium||stage.envi?`<h4>验收决定</h4><p>${esc(gateLabels[gate?.decision??'unknown'])}</p>`:'')+
    (gate?.at?`<h4>验收决定时间</h4><p>${clock(gate.at)}</p>`:'')+
    `</section><section><h4>已分配的 CLI 任务</h4>${runtimeTaskList(stage.tasks,allTasks)}</section>`+
    `<section><h4>证据</h4><p class="runtime-none">${refs?refs+' 项记录':'暂无可显示的引用'}</p>`+
    (refs||gate?.review_task_id?`<button class="runtime-tech-button" data-tech-stage="${esc(stage.id)}">阶段技术详情</button>`:'')+
    '</section></div>';
}
