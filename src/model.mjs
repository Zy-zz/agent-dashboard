export const stateNames={running:'运行中',waiting:'等待协作',completed:'已结束',blocked:'受阻',queued:'待开始',submitted:'已提交',accepted:'已验收'};
export const sources=[
  {name:'OpenAI Agents SDK · Agent orchestration',url:'https://openai.github.io/openai-agents-python/multi_agent/'},
  {name:'A2A Protocol · Specification',url:'https://a2a-protocol.org/latest/specification/'},
  {name:'Google Antigravity · Swarm',url:'https://antigravity.google/docs/swarm/'},
  {name:'LangGraph · Graph API',url:'https://docs.langchain.com/oss/python/langgraph/graph-api'},
  {name:'OpenTelemetry · GenAI observability',url:'https://opentelemetry.io/blog/2026/genai-observability/'}
];
const roles=[
  {id:'lead',column:0,name:'统筹',initial:'CO',tone:'teal',x:3,y:234,brief:'拆解任务、分配职责、汇总交付；负责最终目标，不替代独立验收。',runtime:'Local SDK',model:'模型 A',task:'等待验证结果，汇总交付',state:'waiting'},
  {id:'research',column:1,name:'研究',initial:'RE',x:36,y:54,brief:'收集来源并定义领域模型，交付可追溯的研究结论。',runtime:'Local SDK',model:'模型 B',task:'调研与数据模型已提交',state:'completed'},
  {id:'build',column:1,name:'开发',initial:'DE',tone:'teal',x:36,y:234,brief:'实现界面和事件适配。两个实例分别负责图形界面与输入适配。',runtime:'Local SDK',model:'模型 A / B',task:'交付已验收，等待复核反馈',state:'waiting'},
  {id:'test',column:1,name:'测试',initial:'QA',x:36,y:414,brief:'验证任务行为和跨设备交互，给出独立测试证据。',runtime:'Local SDK',model:'模型 B',task:'运行端到端回归',state:'running'},
  {id:'verify',column:2,name:'验证',initial:'VE',tone:'purple',x:69,y:136,brief:'依据验收条件核对产物，远端验证能力通过 A2A 调用。',runtime:'A2A',model:'远端未披露',task:'等待远端访问凭据',state:'blocked'},
  {id:'deliver',column:2,name:'交付',initial:'SH',x:69,y:332,brief:'整理已验收产物，形成最终交付索引；等待验证完成后执行。',runtime:'Handoff',model:'模型 A',task:'等待验收与交接',state:'queued'}
];
const agents=[
  {id:'agent-01',role_id:'lead',alias:'coordinator',parent_id:null,state:'waiting',model:'模型 A'},
  {id:'agent-02',role_id:'research',alias:'researcher',parent_id:'agent-01',state:'completed',model:'模型 B'},
  {id:'agent-03',role_id:'build',alias:'ui-builder',parent_id:'agent-01',state:'waiting',model:'模型 A'},
  {id:'agent-04',role_id:'build',alias:'event-adapter',parent_id:'agent-01',state:'completed',model:'模型 B'},
  {id:'agent-05',role_id:'test',alias:'qa-runner',parent_id:'agent-01',state:'running',model:'模型 B'},
  {id:'agent-06',role_id:'verify',alias:'remote-verifier',parent_id:null,state:'blocked',model:'未披露'},
  {id:'agent-07',role_id:'deliver',alias:'delivery-writer',parent_id:null,state:'queued',model:'模型 A'}
];
const tasks=[
  {id:'T01',name:'冻结任务范围与验收条件',role:'lead',states:['accepted','accepted','accepted'],depends:[],evidence:'ev-scope',criterion:'范围包含必需功能与可复现的验收条件，并经负责人确认。'},
  {id:'T02',name:'调研协作模式与协议',role:'research',states:['accepted','accepted','accepted'],depends:['T01'],evidence:'ev-research',criterion:'每项事实引用官方来源，区分产品事实与设计推论。'},
  {id:'T03',name:'定义通用事件与数据模型',role:'research',states:['submitted','accepted','accepted'],depends:['T02'],evidence:'ev-schema',criterion:'覆盖角色、实例、任务、关系、调用、证据；稳定 ID 可关联且无重复。'},
  {id:'T04',name:'实现工作区与任务导航',role:'build',states:['running','accepted','accepted'],depends:['T01'],evidence:'ev-shell',criterion:'所有主入口可切换，所选运行与筛选上下文一致。'},
  {id:'T05',name:'实现角色关系图',role:'build',states:['queued','accepted','accepted'],depends:['T03'],evidence:'ev-graph',criterion:'多对多关系可分层查看，每个角色可展开到运行实例。'},
  {id:'T06',name:'接入统一事件与去重',role:'build',states:['queued','running','accepted'],depends:['T03'],evidence:'ev-ingest',criterion:'重复事件不重计；乱序更新不倒退状态；原始事件可追溯。'},
  {id:'T07',name:'校验指标与状态计算',role:'test',states:['queued','accepted','accepted'],depends:['T03'],evidence:'ev-metrics',criterion:'费用不重复汇总，未知值不补零，已提交不计为已验收。'},
  {id:'T08',name:'验证移动端与键盘交互',role:'test',states:['queued','running','submitted'],depends:['T04','T05'],evidence:'ev-mobile',criterion:'窄屏内容可访问，所有关键操作可用键盘完成。'},
  {id:'T09',name:'运行端到端回归',role:'test',states:['queued','queued','running'],depends:['T06'],evidence:null,criterion:'从事件输入到关系图、指标、证据完成真实运行回放。'},
  {id:'T10',name:'完成远端独立验收',role:'verify',states:['queued','blocked','blocked'],depends:['T05','T07'],evidence:null,criterion:'远端验证器在独立环境复现关键验收场景。',blocker:'缺少测试环境访问凭据；需要工作区负责人提供。'},
  {id:'T11',name:'核对产物与验收报告',role:'verify',states:['queued','queued','submitted'],depends:['T06','T07'],evidence:'ev-review',criterion:'交付版本、证据哈希和验收范围相互匹配。'},
  {id:'T12',name:'整理最终交付索引',role:'deliver',states:['queued','queued','queued'],depends:['T08','T09','T10','T11'],evidence:null,criterion:'所有前置通过后形成可访问、版本明确的交付索引。'}
];
const calls=[
  {id:'call-01',finished_at:'2026-11-26T06:09:32Z',agent_id:'agent-01',at:0,input:18000,output:7500,cache:12000,cost:2.10,generation_seconds:125,ttft:1.8},
  {id:'call-02',finished_at:'2026-11-26T06:09:50Z',agent_id:'agent-02',at:0,input:8000,output:3600,cache:4000,cost:.70,generation_seconds:60,ttft:1.2},
  {id:'call-03',finished_at:'2026-11-26T06:18:20Z',agent_id:'agent-02',at:1,input:6500,output:2900,cache:2500,cost:.55,generation_seconds:50,ttft:1.4},
  {id:'call-04',finished_at:'2026-11-26T06:10:00Z',agent_id:'agent-03',at:0,input:12000,output:5200,cache:8000,cost:1.20,generation_seconds:80,ttft:1.5},
  {id:'call-05',finished_at:'2026-11-26T06:20:00Z',agent_id:'agent-03',at:1,input:24000,output:12000,cache:16000,cost:2.46,generation_seconds:150,ttft:1.7},
  {id:'call-06',finished_at:'2026-11-26T06:26:45Z',agent_id:'agent-04',at:2,input:20000,output:8000,cache:12000,cost:1.82,generation_seconds:100,ttft:1.3},
  {id:'call-07',finished_at:'2026-11-26T06:19:10Z',agent_id:'agent-05',at:1,input:9000,output:3000,cache:5000,cost:.75,generation_seconds:50,ttft:1.1},
  {id:'call-08',finished_at:'2026-11-26T06:28:03Z',agent_id:'agent-05',at:2,input:15000,output:5000,cache:9000,cost:1.40,generation_seconds:100,ttft:1.4},
  {id:'call-09',finished_at:'2026-11-26T06:20:00Z',agent_id:'agent-06',at:1,input:7000,output:2500,cache:2000,cost:.65,generation_seconds:50,ttft:2.1},
  {id:'call-10',finished_at:'2026-11-26T06:29:55Z',agent_id:'agent-06',at:2,input:10000,output:3200,cache:3000,cost:.85,generation_seconds:80,ttft:2.7},
  {id:'call-11',finished_at:'2026-11-26T06:30:00Z',agent_id:'agent-06',at:2,input:null,output:null,cache:null,cost:null,generation_seconds:null,ttft:null}
];
const commonEdges=[
  {from:'lead',to:'research',kind:'delegates',label:'委派',at:0},
  {from:'lead',to:'build',kind:'delegates',label:'委派',at:0},
  {from:'lead',to:'test',kind:'delegates',label:'委派',at:1},
  {from:'build',to:'verify',kind:'message',label:'提交 · 8',at:1},
  {from:'test',to:'verify',kind:'message',label:'测试 · 3',at:1},
  {from:'verify',to:'build',kind:'message',label:'返工 · 2',at:2,feedback:true},
  {from:'verify',to:'deliver',kind:'message',label:'待移交',at:2,handoff:true,planned:true},
  {from:'research',to:'build',kind:'dependency',label:'T03 → T05',at:0},
  {from:'build',to:'test',kind:'dependency',label:'T06 → T09',at:1}
];
const events=[
  {id:'event-01',at:0,time:'14:10:02',role:'lead',title:'任务范围 v3 已确认',detail:'12 项任务与验收条件已冻结；预算为模拟 USD 40。'},
  {id:'event-02',at:0,time:'14:10:15',role:'lead',title:'委派研究与开发任务',detail:'创建独立实例并登记从属关系。'},
  {id:'event-03',at:1,time:'14:18:20',role:'research',title:'事件模型通过验收',detail:'T03 已验收，版本 schema-v0.1；开发继续实现适配。'},
  {id:'event-04',at:1,time:'14:20:05',role:'verify',title:'远端验证请求受阻',detail:'A2A 任务进入 input-required，等待测试环境访问凭据。'},
  {id:'event-05',at:2,time:'14:27:16',role:'verify',title:'向开发角色返回 2 项修改意见',detail:'反馈已关联 T06 的第 2 次尝试；后续适配验收通过。'},
  {id:'event-06',at:2,time:'14:29:03',role:'test',title:'移动端结果已提交，等待验收',detail:'T08 当前为 submitted；不计入已验收进度。'},
  {id:'event-07',at:2,time:'14:29:42',role:'test',title:'正在执行端到端回归',detail:'T09 运行中；交付任务继续等待前置通过。'}
];
export const evidence={
  'ev-scope':{name:'任务范围与验收条件',type:'范围基线',body:'范围 v3\n任务数量：12\n验收基准：每个任务必须有结果和验证证据\n预算：USD 40（演示）'},
  'ev-research':{name:'协作模式调研',type:'研究资料',body:'已列出 OpenAI Agents SDK、A2A、Antigravity Swarm、LangGraph 和 OpenTelemetry 官方来源。\n本文中的产品功能是设计建议，不是这些平台已提供的通用接口。'},
  'ev-schema':{name:'通用事件模型 v0.1',type:'数据契约',body:'event_id · source · source_event_id · occurred_at · ingested_at\nproject_id · run_id · role_id · agent_id · task_id · attempt_id\nevent_type · payload · source_ref · schema_version\n去重键：(source, source_event_id)；跨源调用关联后按 canonical_call_id 汇总。'},
  'ev-shell':{name:'工作区导航检查',type:'验证记录',body:'原型演示证据\n检查：协作图 / 任务 / 性能与费用 / 事件 / 接入状态\n实际产品接入与完整回归仍待实现。'},
  'ev-graph':{name:'角色关系图检查',type:'界面证据',body:'原型演示证据\n检查：单角色多实例、多条关系、角色重命名、消息与依赖分层。\n这里展示的是模拟验收记录，不是实际集成的测试报告。'},
  'ev-ingest':{name:'事件适配验收记录',type:'验证记录',body:'原型演示证据\n幂等键按源命名空间隔离。\n源序列处理乱序事件；不能仅凭客户端时间覆盖状态。\n当前 HTML 未实现真实事件入口。'},
  'ev-metrics':{name:'指标计算检查',type:'验证记录',body:'原型演示证据\n已计价费用：USD 12.48，另有 1 条未知费用。\n已验收任务：7 / 12。\n已提交未验收：2。\n未知字段不填 0；角色汇总从唯一调用集合推导。'},
  'ev-mobile':{name:'移动端检查草稿',type:'待验收产物',body:'原型演示证据\n执行状态：已提交\n验收状态：pending\n提交物不能作为通过验收的证明。'},
  'ev-review':{name:'交付验收草稿',type:'待验收产物',body:'原型演示证据\n执行状态：已提交\n待补充：远端验证结果与端到端回归结果。'}
};
export const scenarioMeta={
  mixed:{name:'混合协作',code:'RUN-024',tags:['主从 + A2A','7 个实例','多对多通信'],note:'本地子实例执行，远端验证通过 A2A 协作。'},
  hierarchy:{name:'Agent + Subagents',code:'RUN-025',tags:['委派与回传','多级从属'],note:'独立子实例回传给调用方；控制权保留在统筹实例。'},
  a2a:{name:'A2A 联邦协作',code:'RUN-026',tags:['跨运行时','Task / Message / Artifact'],note:'各角色为独立服务；A2A 只保证协议交互，内部实例和用量不一定可见。'},
  swarm:{name:'Antigravity Swarm',code:'RUN-027',tags:['共享看板','命名 Worker','Verifier'],note:'协调者、Worker 和验证角色通过共享看板交换信息。'},
  single:{name:'单 Agent',code:'RUN-028',tags:['单实例','工具调用循环'],note:'同一个实例执行所有任务；工具与模型调用在详情中展开。'}
};
export function scenario(mode='mixed',checkpoint=2){
  if(!scenarioMeta[mode])throw new Error('Unknown scenario');
  if(![0,1,2].includes(checkpoint))throw new Error('Unknown checkpoint');
  let rs=roles.map(r=>({...r}));let as=agents.map(a=>({...a}));let es=commonEdges.filter(e=>e.at<=checkpoint).map(e=>({...e}));
  let ts=tasks.map(t=>({...t,state:t.states[checkpoint],milestone:Number(t.id.slice(1))<=3?'M1':Number(t.id.slice(1))<=6?'M2':'M3',priority:['T01','T03','T10'].includes(t.id)?'P0':'P1'}));let cs=calls.filter(c=>c.at<=checkpoint).map(c=>({...c}));
  let ev=events.filter(e=>e.at<=checkpoint).map(e=>({...e}));
  if(mode==='single'){
    rs=[{...rs[0],name:'全栈执行',x:36,y:205,state:'running',brief:'同一执行实例负责研究、开发、测试和交付；工具与模型调用属于该实例的执行循环。',task:'同一实例执行全部任务'}];
    as=[{...as[0],state:'running',alias:'generalist'}];es=[];
    ts=ts.map(t=>({...t,role:'lead'}));cs=cs.map(c=>({...c,agent_id:'agent-01'}));ev=ev.map(e=>({...e,role:'lead'}));
  }else if(mode==='hierarchy'){
    as=as.map(a=>({...a,parent_id:a.id==='agent-06'?'agent-05':a.id==='agent-07'?'agent-06':a.parent_id}));
    rs=rs.map(r=>({...r,runtime:'Local SDK',model:r.id==='verify'?'模型 B':r.model,brief:r.id==='verify'?'作为测试实例的子实例，依据验收条件独立核对产物。':r.brief}));
    es=es.filter(e=>!e.handoff);
    es.push({from:'test',to:'verify',kind:'delegates',label:'子任务验证',at:0},{from:'verify',to:'deliver',kind:'delegates',label:'交付子任务',at:0});
  }else if(mode==='a2a'){
    as=as.map(a=>({...a,parent_id:null}));rs=rs.map(r=>({...r,runtime:'A2A',model:'服务内部模型未知'}));
    es=es.map(e=>({...e,kind:e.kind==='delegates'?'message':e.kind,label:e.kind==='delegates'?'请求 / 响应':e.label}));
  }else if(mode==='swarm'){
    as=as.map(a=>({...a,parent_id:null}));rs=rs.map(r=>({...r,runtime:'Antigravity',model:r.id==='verify'?'验证模型':'执行模型',brief:r.id==='verify'?'读取共享看板、检查变更并执行独立验证；把结果反馈给 Worker。':r.brief}));
    es=es.map(e=>({...e,kind:e.kind==='delegates'?'message':e.kind,label:e.kind==='delegates'?'发布 Brief':e.handoff?'发布交付结果':e.label}));
  }
  if(mode==='single'){
    ts=ts.map(t=>t.id==='T10'?{...t,name:'完成独立工具验收',criterion:'独立测试工具在测试环境复现关键验收场景。'}:t);
    ev=ev.map(e=>e.id==='event-04'?{...e,title:'独立验证工具等待访问凭据',detail:'工具无法访问测试环境；等待工作区负责人补充凭据。'}:e);
    ev=ev.map(e=>({...e,title:e.id==='event-02'?'开始研究与开发任务':e.title,detail:e.id==='event-02'?'同一个实例按任务范围依次执行，不创建独立子实例。':e.detail}));
  }else if(mode==='hierarchy'){
    ev=ev.map(e=>e.id==='event-04'?{...e,title:'验证子实例等待访问凭据',detail:'本地验证子实例需要测试环境凭据；已向父实例报告。'}:e);
  }else if(mode==='a2a'){
    ev=ev.map(e=>({...e,title:e.id==='event-02'?'向独立 Agent 服务发送任务请求':e.title,detail:e.id==='event-02'?'使用命名空间关联远端服务任务；服务之间没有父子实例关系。':e.detail}));
  }else if(mode==='swarm'){
    ev=ev.map(e=>e.id==='event-04'?{...e,title:'Verifier 在看板上报告阻塞',detail:'验证角色等待测试环境凭据，通过共享看板请求协调者协助。'}:e);
    ev=ev.map(e=>({...e,title:e.id==='event-02'?'在共享看板发布任务 Brief':e.title,detail:e.id==='event-02'?'命名 Worker 领取各自范围，通过 Board 与验证角色交换结果。':e.detail}));
  }
  if(checkpoint<2){
    rs=rs.map(r=>({...r,state:r.id==='research'?(checkpoint===0?'running':'completed'):r.id==='verify'?(checkpoint===0?'queued':'blocked'):r.id==='deliver'||r.id==='test'&&checkpoint===0?'queued':r.id==='lead'&&mode!=='single'?'waiting':'running'}));
    as=as.map(a=>({...a,state:rs.find(r=>r.id===a.role_id)?.state||a.state}));
  }
  if(checkpoint<2)rs=rs.map(r=>({...r,task:r.id==='build'?'关系图交互与事件适配':r.id==='research'&&checkpoint===0?'整理官方来源与领域模型':r.id==='test'&&checkpoint===0?'等待验收基线与开发产物':r.task}));
  return {mode,checkpoint,meta:scenarioMeta[mode],roles:rs,agents:as,edges:es,tasks:ts,calls:cs,events:ev,budget:40,minutes:20,time:['14:10','14:20','14:30'][checkpoint]};
}
export function fleetScenario(){
  const data=scenario();
  data.machines=[
    {id:'machine-mac',name:'mac-studio',os:'macOS · arm64',status:'online'},
    {id:'machine-linux',name:'linux-worker',os:'Linux · x86_64',status:'online'},
    {id:'machine-windows',name:'windows-verify',os:'Windows · x86_64',status:'online'}
  ];
  data.clusters=[
    {id:'build-cluster',machine_id:'machine-mac',name:'产品开发',runtime:'Agent + Subagents',run_id:'RUN-024'},
    {id:'quality-cluster',machine_id:'machine-linux',name:'质量回归',runtime:'Antigravity Swarm',run_id:'QA-008'},
    {id:'review-cluster',machine_id:'machine-windows',name:'独立验收',runtime:'A2A',run_id:'REV-003'}
  ];
  data.roles.splice(3,0,{id:'quality-lead',kind:'lead',name:'质量统筹',initial:'CO',runtime:'Antigravity',model:'模型 B',state:'running',task:'协调回归任务与验收结果',brief:'在共享看板拆解回归任务，汇总测试结果，并向开发集群报告。'});
  for(const role of data.roles){
    role.kind??=role.id;
    role.cluster_id=['quality-lead','test'].includes(role.id)?'quality-cluster':['verify','deliver'].includes(role.id)?'review-cluster':'build-cluster';
    const cluster=data.clusters.find(c=>c.id===role.cluster_id);
    role.machine_id=cluster.machine_id;role.run_id=cluster.run_id;
    if(role.cluster_id==='quality-cluster')role.runtime='Antigravity';
  }
  data.agents.push({id:'agent-08',role_id:'quality-lead',alias:'quality-coordinator',parent_id:null,state:'running',model:'模型 B'});
  for(const agent of data.agents){
    const role=data.roles.find(r=>r.id===agent.role_id);
    agent.machine_id=role.machine_id;agent.cluster_id=role.cluster_id;
    if(role.cluster_id==='quality-cluster')agent.parent_id=null;
  }
  data.tasks.push({id:'T13',name:'协调回归与独立验收',role:'quality-lead',state:'running',depends:['T03'],evidence:null,criterion:'测试任务有明确执行者，结果向开发与验收集群可追溯地汇总。',milestone:'M3',priority:'P1'});
  for(const task of data.tasks){const role=data.roles.find(r=>r.id===task.role);task.cluster_id=role.cluster_id;task.run_id=role.run_id;}
  for(const call of data.calls){const agent=data.agents.find(a=>a.id===call.agent_id);call.machine_id=agent.machine_id;call.cluster_id=agent.cluster_id;}
  data.edges=data.edges.map(e=>e.from==='lead'&&e.to==='test'?{...e,to:'quality-lead'}:e);
  data.edges.push({from:'quality-lead',to:'test',kind:'message',label:'分配回归',at:2});
  return data;
}
export function scopeSummary(data,{machineId=null,clusterId=null}={}){
  const roles=data.roles.filter(r=>(!machineId||r.machine_id===machineId)&&(!clusterId||r.cluster_id===clusterId)),ids=new Set(roles.map(r=>r.id));
  return summary({...data,roles,agents:data.agents.filter(a=>ids.has(a.role_id)),tasks:data.tasks.filter(t=>ids.has(t.role))});
}
export function roleHasIssue(role){return ['blocked','failed','error'].includes(role.state);}
export function summary(data,roleId=null){
  const selectedAgents=data.agents.filter(a=>!roleId||a.role_id===roleId);
  const agentIds=new Set(selectedAgents.map(a=>a.id));
  const calls=[...new Map(data.calls.filter(c=>agentIds.has(c.agent_id)).map(c=>[c.id,c])).values()];
  const tasks=data.tasks.filter(t=>!roleId||t.role===roleId);
  const unknownCost=calls.filter(c=>c.cost===null).length;
  return {roles:roleId?1:data.roles.length,instances:selectedAgents.length,active:selectedAgents.filter(a=>a.state==='running').length,tasks:tasks.length,accepted:tasks.filter(t=>t.state==='accepted').length,submitted:tasks.filter(t=>t.state==='submitted').length,blocked:tasks.filter(t=>t.state==='blocked').length,cost:calls.reduce((s,c)=>s+(c.cost??0),0),unknownCost,priced:calls.length-unknownCost,calls:calls.length,input:calls.reduce((s,c)=>s+(c.input??0),0),output:calls.reduce((s,c)=>s+(c.output??0),0),cache:calls.reduce((s,c)=>s+(c.cache??0),0),unknownUsage:calls.filter(c=>c.input===null||c.output===null).length};
}
export function throughput(data,windowMinutes=1){
  const bins=[{time:'14:26',tokens:2160},{time:'14:27',tokens:2700},{time:'14:28',tokens:3300},{time:'14:29',tokens:3960},{time:'14:30',tokens:3360}];
  const shift=data.checkpoint===0?-20:data.checkpoint===1?-10:0;
  const factor=[.35,.7,1][data.checkpoint];
  const series=bins.map(b=>({time:shift?`14:${String(Number(b.time.slice(3))+shift).padStart(2,'0')}`:b.time,tokens:Math.round(b.tokens*factor),seconds:60}));
  const chosen=series.slice(-windowMinutes);
  return {series,tps:chosen.reduce((n,b)=>n+b.tokens,0)/(chosen.length*60),coverage:data.checkpoint===2?'2 / 3':'2 / 2',partial:data.checkpoint===2};
}

export function metricSeries(data,{minutes=5,start=null,end=null}={}){
  const tp=throughput(data,5);
  const minute=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
  const clock=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
  const calls=[...new Map(data.calls.filter(c=>c.finished_at).map(c=>[c.id,{...c,time:new Date(Date.parse(c.finished_at)+8*3600000).toISOString().slice(11,16)}])).values()];
  const last=minute(tp.series.at(-1).time),first=Math.min(minute(tp.series[0].time),...calls.map(c=>minute(c.time)));
  const to=Math.min(last,end===null?last:minute(end)),from=Math.max(first,start===null?(minutes===null?first:to-minutes+1):minute(start));
  const bins=Array.from({length:Math.max(0,to-from+1)},(_,i)=>{
    const time=clock(from+i),sample=tp.series.find(b=>b.time===time);
    return {time,tokens:sample?.tokens??null,seconds:60,tps:sample?sample.tokens/sample.seconds:null,knownCost:0,unpriced:0,partial:tp.partial};
  });
  for(const call of calls){
    const bin=bins.find(b=>b.time===call.time);if(!bin)continue;
    if(call.cost===null)bin.unpriced++;else bin.knownCost+=call.cost;
  }
  return bins;
}
