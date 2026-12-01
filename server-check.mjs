import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rename,rmdir,unlink,utimes,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const binary=join(root,'target','release',process.platform==='win32'?'agent-dashboard.exe':'agent-dashboard');
const directory=await mkdtemp(join(root,'target','dashboard-http-check-'));
const stateFile=join(directory,'runtime-state.json');
const altiumFile=join(directory,'altium-state.json');
const enviFile=join(directory,'envi-state.json');
const tecplotFile=join(directory,'tecplot-state.json');
const pending=join(directory,'.pending-state');

async function withServer(args, check){
  const child=spawn(binary,['--bind','127.0.0.1:0',...args],{cwd:directory,stdio:['ignore','pipe','pipe'],windowsHide:true});
  let stderr='';
  child.stderr.on('data',chunk=>{stderr+=chunk;});
  const lines=createInterface({input:child.stdout});
  let timer;
  try{
    const base=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(new Error('Rust server startup timed out: '+stderr)),10000);
      child.once('error',reject);
      child.once('exit',code=>reject(new Error(`Rust server exited ${code}: ${stderr}`)));
      lines.on('line',line=>{
        const match=/^Agent Dashboard: (http:\/\/127\.0\.0\.1:\d+\/)$/.exec(line);
        if(match)resolve(match[1]);
      });
    });
    clearTimeout(timer);
    await check(base);
  }finally{
    clearTimeout(timer);lines.close();
    if(child.pid&&child.exitCode===null&&child.signalCode===null){
      const exited=once(child,'exit');child.kill();await exited;
    }
  }
}

async function publish(state){
  await writeFile(pending,JSON.stringify(state));
  await rename(pending,stateFile);
}

try{
  await withServer([],async base=>{
    for(const [path,file,type] of [
      ['','index.html','text/html; charset=utf-8'],
      ['index.html','index.html','text/html; charset=utf-8'],
      ['design.html','design.html','text/html; charset=utf-8'],
      ['design.css','design.css','text/css; charset=utf-8']
    ]){
      const response=await fetch(base+path);
      assert.equal(response.status,200,path);
      assert.equal(response.headers.get('content-type'),type,path);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(join(root,'dist',file)),path);
    }
    const head=await fetch(base,{method:'HEAD'});
    assert.equal(head.status,200);assert.equal(await head.text(),'');
    assert.equal(Number(head.headers.get('content-length')),(await readFile(join(root,'dist','index.html'))).length);
    for(const path of ['missing','Cargo.toml','src/app.js','api/runtime','api/runtime/altium','api/runtime/envi','api/runtime/tecplot'])assert.equal((await fetch(base+path)).status,404,path);
    assert.equal((await fetch(base,{method:'POST'})).status,405);
    console.log('PASS: Rust HTTP assets, MIME types, HEAD, 404/405 and operation without an asset directory.');
  });

  await withServer(['--runtime-state',stateFile],async base=>{
    const endpoint=base+'api/runtime';
    const check=async (code,status,error)=>{
      const response=await fetch(endpoint);
      assert.equal(response.status,code);
      assert.equal(response.headers.get('content-type'),'application/json; charset=utf-8');
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      const body=await response.json();
      assert.equal(body.schema,'vasp-dashboard-runtime-v1');
      assert.equal(body.status,status);
      assert.equal(body.error,error);
      return body;
    };
    for(const path of ['','index.html']){
      const response=await fetch(base+path);
      assert.equal(response.status,200);
      assert.match(await response.text(),/<html lang="zh-CN" data-runtime-mode="live">/);
    }
    assert.equal((await check(503,'unavailable','state_missing')).snapshot,null);
    const at=new Date().toISOString();
    const legacyId='11111111-1111-4111-8111-111111111111';
    const namedId='22222222-2222-4222-8222-222222222222';
    const task={owner:'governor',stage:'P0',type:'coordination',state:'completed',created_at:at,updated_at:at,
      source_peer:'operator',source_task_id:null,review_of_task_id:null,callback_peer:null,artifact_ids:[]};
    const receipt='fixture invocation reference';
    const prefix='Fixture <img> text. ';
    const atAssignmentLimit=prefix+'\u{1F9EA}'.repeat(16_000-prefix.length);
    const snapshot={
      at,source_id:'a2a:zy-windows-02:vasp-personal-initial',run_id:'vasp-personal-initial',protocol:'0.3.0',campaign_state:'active',
      machine:{id:'a2a:zy-windows-02',name:'zy-windows-02',os:'Windows Server 2022'},
      agents:[{id:'governor',role:'coordination'}],
      tasks:[{...task,id:legacyId},{...task,id:namedId,title:'校验总流程',summary:'核对回调。',assignment:{text:atAssignmentLimit,redacted:true,truncated:false}}],
      invocations:[{peer:'governor',task_id:namedId,started_at:at,finished_at:at,
        requested_model:'gpt-6.2-sol',requested_effort:'max',verified_model:null,verified_effort:null,
        read_only_verified:false,reference:receipt,usage:[{input_tokens:40,output_tokens:10}],
        attribution:{basis:'session_delta',tokens:{input_tokens:20,output_tokens:5},elapsed_ms:4000,baseline_reference:'fixture baseline reference'}}],
      gates:Object.fromEntries(Array.from({length:13},(_,i)=>[`P${i}`,{decision:'unknown',at:null,review_task_id:null,evidence:[]}])),
    };
    const state={schema:'vasp-dashboard-runtime-v1',status:'live',error:null,checked_at:at,snapshot};
    await publish(state);
    assert.deepEqual(await check(200,'live',null),state);
    await publish({...state,snapshot:{...snapshot,tasks:[{...task,id:legacyId,title:'<fixture>',summary:'a'.repeat(201)},snapshot.tasks[1]]}});
    assert.deepEqual(await check(200,'live',null),state);
    await publish(state);
    await publish({...state,snapshot:{...snapshot,tasks:[{...task,id:legacyId,assignment:{text:atAssignmentLimit+'文',redacted:false,truncated:false}},snapshot.tasks[1]]}});
    assert.deepEqual(await check(200,'live',null),state);
    await publish(state);
    const pricedCall={...snapshot.invocations[0],verified_model:'gpt-6.2-sol',estimated_usd:0.0000805,
      attribution:{...snapshot.invocations[0].attribution,tokens:{input_tokens:20,output_tokens:5,cached_input_tokens:5}}};
    const pricing={source:'flowline_local_plist',catalog_updated_ms:1795657473497,rates:{'gpt-6.2-sol':[0.000002,0.000010,0.0000001]}};
    const priced={...snapshot,invocations:[pricedCall],pricing};
    await publish({...state,snapshot:priced});
    assert.deepEqual((await check(200,'live',null)).snapshot,priced);
    const legacyPricing={source:pricing.source,cache_mtime_ms:Date.parse(at),rates:pricing.rates};
    await publish({...state,snapshot:{...priced,pricing:legacyPricing}});
    const legacy=(await check(200,'live',null)).snapshot;
    assert.deepEqual(legacy.pricing,{...pricing,catalog_updated_ms:null});
    assert.equal(legacy.invocations[0].estimated_usd,pricedCall.estimated_usd);
    await publish({...state,snapshot:{...priced,pricing:{...pricing,rates:{'gpt-6.2-sol':[-1,0,0],'gpt-4':[1,1,1]}}}});
    const badPrice=(await check(200,'live',null)).snapshot;
    assert.deepEqual(badPrice.pricing.rates,{});
    assert.equal(badPrice.invocations[0].estimated_usd,undefined);
    assert.equal((await fetch(base+'prices.plist')).status,404);
    await publish(state);
    const head=await fetch(endpoint,{method:'HEAD'});
    assert.equal(head.status,200);assert.equal(await head.text(),'');
    assert.equal((await fetch(endpoint,{method:'POST'})).status,405);
    assert.equal((await fetch(base+'runtime-state.json')).status,404);
    assert.equal((await fetch(base+'api/runtime/extra')).status,404);
    const query=await fetch(endpoint+'?file=Cargo.toml');
    assert.deepEqual(await query.json(),state);
    const old=new Date(Date.now()-60_000);
    await utimes(stateFile,old,old);
    assert.deepEqual((await check(200,'stale','collector_stale')).snapshot,snapshot);
    await publish({...state,status:'unavailable',error:'source_unreachable'});
    assert.deepEqual((await check(503,'unavailable','source_unreachable')).snapshot,snapshot);
    await publish({...state,status:'failed',error:'source_too_large'});
    assert.deepEqual((await check(503,'failed','source_too_large')).snapshot,snapshot);
    await publish({...state,snapshot:{...snapshot,history:['fixture-disallowed-field']}});
    assert.equal((await check(503,'failed','state_invalid')).snapshot,null);
    await writeFile(stateFile,'invalid state fixture');
    assert.equal((await check(503,'failed','state_invalid')).snapshot,null);
    console.log('PASS: Rust live runtime route, reload, staleness, failure, isolation and read-only methods.');
  });

  await withServer(['--runtime-state',stateFile,'--altium-state',altiumFile],async base=>{
    const endpoint=base+'api/runtime/altium';
    const missing=await fetch(endpoint);
    assert.equal(missing.status,503);
    assert.equal((await missing.json()).schema,'altium-dashboard-runtime-v1');
    assert.match(await (await fetch(base)).text(),/data-runtime-mode="live" data-altium="live"/);
    assert.equal((await fetch(base+'api/runtime/envi')).status,404);
    const at=new Date().toISOString(),run='altium-personal-11111111-1111-4111-8111-111111111111';
    const snapshot={at,source_id:'a2a:zy-windows-01:'+run,run_id:run,protocol:'A2A',campaign_state:null,
      machine:{id:'a2a:zy-windows-01',name:'zy-windows-01',os:null},
      agents:[{id:'governor',role:null,model:'gpt-6.1-sol',effort:'max',model_observed:true}],tasks:[],
      gates:{P9:{decision:'failed',at,review_task_id:null,evidence:[]}},invocations:[],
      phases:[{id:'P9',name:'工作站界面',status:'repair_in_progress',criterion:null,depends:[]}],
      responses:[{peer:'governor',at,usd:0.25}]};
    const state={schema:'altium-dashboard-runtime-v1',status:'live',error:null,checked_at:at,snapshot};
    await writeFile(altiumFile,JSON.stringify(state));
    await publish(state);
    const altium=await fetch(endpoint);
    assert.equal(altium.status,200);
    assert.equal(altium.headers.get('cache-control'),'no-store');
    assert.deepEqual(await altium.json(),state);
    const ninetySeconds=new Date(Date.now()-90_000);
    await utimes(altiumFile,ninetySeconds,ninetySeconds);
    assert.equal((await (await fetch(endpoint)).json()).status,'live');
    const expired=new Date(Date.now()-181_000);
    await utimes(altiumFile,expired,expired);
    assert.equal((await (await fetch(endpoint)).json()).status,'stale');
    await writeFile(altiumFile,JSON.stringify({...state,status:'unavailable',error:'source_unreachable'}));
    assert.equal((await fetch(endpoint)).status,503,'Connection failure must not wait for the snapshot grace period.');
    await writeFile(altiumFile,JSON.stringify(state));
    const vasp=await fetch(base+'api/runtime');
    assert.equal(vasp.status,503);
    assert.equal((await vasp.json()).error,'state_invalid');
    assert.equal((await fetch(endpoint,{method:'POST'})).status,405);
    console.log('PASS: Optional Altium runtime route serves its own validated state independently of VASP.');
  });

  await withServer(['--runtime-state',stateFile,'--altium-state',altiumFile,'--envi-state',enviFile],async base=>{
    const at=new Date().toISOString(),schema='envi-dashboard-runtime-v1';
    const unknown={decision:'unknown',at:null,review_task_id:null,evidence:[]};
    const workflow=['M0','M1'].map((id,index)=>({id,name:id,phase:'ENVI',criterion:'独立验证',authorized:true,depends:index?['M0']:[]}));
    const snapshot={at,source_id:'a2a:crucible-win-17:envi-personal',run_id:'envi-personal',protocol:'0.3.0',campaign_state:'active',
      machine:{id:'a2a:crucible-win-17',name:'CRUCIBLE-WIN-17',os:'Windows'},
      agents:[{id:'governor',role:'coordination',model:'gpt-6.1-sol',effort:'xhigh'}],tasks:[],invocations:[],
      gates:{M0:unknown,M1:unknown},workflow};
    const state={schema,status:'live',error:null,checked_at:at,snapshot};
    const {workflow:_,...other}=snapshot;
    await publish({...state,schema:'vasp-dashboard-runtime-v1',snapshot:{...other,source_id:'a2a:zy-windows-02:vasp-personal',run_id:'vasp-personal',
      machine:{id:'a2a:zy-windows-02',name:'zy-windows-02',os:null},gates:Object.fromEntries(Array.from({length:13},(_,i)=>[`P${i}`,unknown]))}});
    await utimes(altiumFile,new Date(),new Date());
    const assertOtherSources=async()=>{
      for(const [path,type] of [['api/runtime','vasp'],['api/runtime/altium','altium']]){
        const response=await fetch(base+path);
        assert.equal(response.status,200);
        assert.equal((await response.json()).schema,`${type}-dashboard-runtime-v1`);
      }
    };
    const endpoint=base+'api/runtime/envi';
    for(const path of ['','index.html'])assert.match(await (await fetch(base+path)).text(),/data-runtime-mode="live" data-altium="live" data-envi="live"/);
    assert.equal((await fetch(endpoint)).status,503);
    await assertOtherSources();
    await writeFile(enviFile,JSON.stringify(state));
    const live=await fetch(endpoint);
    assert.equal(live.status,200);
    assert.equal(live.headers.get('cache-control'),'no-store');
    assert.deepEqual(await live.json(),state);
    const old=new Date(Date.now()-31_000);
    await utimes(enviFile,old,old);
    assert.equal((await (await fetch(endpoint)).json()).error,'collector_stale');
    await writeFile(enviFile,JSON.stringify({...state,snapshot:{...snapshot,gates:{...snapshot.gates,
      M1:{decision:'passed',at,review_task_id:null,evidence:['docs/evidence/M1/review.json']}}}}));
    assert.equal((await (await fetch(endpoint)).json()).error,'state_invalid');
    const m2Workflow=[...workflow,{id:'M2',name:'M2',phase:'扩展',criterion:'独立验证',authorized:true,depends:['M1']}];
    const m2State={...state,snapshot:{...snapshot,workflow:m2Workflow,
      gates:{M0:{decision:'passed',at,review_task_id:null,evidence:['docs/evidence/M0/review.json']},
        M1:{decision:'passed',at,review_task_id:null,evidence:['docs/evidence/M1/review.json']},M2:unknown},
      active_group_id:'group-02',
      groups:[
        {id:'group-01',name:'M0-M1',stages:['M0','M1'],status:'completed',created_at:at,archived_at:at,launched_by:'operator',peers:['governor']},
        {id:'group-02',name:'M2',stages:['M2'],status:'active',created_at:at,launched_by:'governor',peers:['governor']},
      ]}};
    await writeFile(enviFile,JSON.stringify(m2State));
    const liveM2=await fetch(endpoint);
    assert.equal(liveM2.status,200);
    assert.deepEqual(await liveM2.json(),m2State);
    assert.equal((await fetch(endpoint,{method:'POST'})).status,405);
    await assertOtherSources();
    console.log('PASS: Three-source HTTP routes remain isolated on ENVI missing, live, stale and invalid states.');
  });

  await withServer(['--runtime-state',stateFile,'--envi-state',enviFile,'--tecplot-state',tecplotFile],async base=>{
    const at=new Date().toISOString();
    const unknown={decision:'unknown',at:null,review_task_id:null,evidence:[]};
    const snapshot={at,source_id:'a2a:crucible-win-22:tecplot-personal',run_id:'tecplot-personal',protocol:'0.3.0',campaign_state:'active',
      machine:{id:'a2a:crucible-win-22',name:'CRUCIBLE-WIN-22',os:'Windows'},
      agents:[{id:'governor',role:'coordination',effort:'xhigh'}],tasks:[],invocations:[],
      workflow:Array.from({length:5},(_,i)=>({id:`M${i}`,name:`M${i}`,phase:'Tecplot',criterion:'独立验证',authorized:i<2,depends:i?[`M${i-1}`]:[]})),
      gates:Object.fromEntries(Array.from({length:5},(_,i)=>[`M${i}`,unknown]))};
    const state={schema:'tecplot-dashboard-runtime-v1',status:'live',error:null,checked_at:at,snapshot};
    const endpoint=base+'api/runtime/tecplot';
    assert.match(await (await fetch(base)).text(),/data-envi="live" data-tecplot="live"/);
    assert.equal((await fetch(endpoint)).status,503);
    await writeFile(tecplotFile,JSON.stringify(state));
    assert.deepEqual(await (await fetch(endpoint)).json(),state);
    const old=new Date(Date.now()-31_000);
    await utimes(tecplotFile,old,old);
    assert.equal((await (await fetch(endpoint)).json()).error,'collector_stale');
    await writeFile(tecplotFile,JSON.stringify({...state,snapshot:{...snapshot,run_id:'envi-personal'}}));
    assert.equal((await (await fetch(endpoint)).json()).error,'state_invalid');
    const historical=JSON.parse(await readFile(enviFile,'utf8'));
    historical.status='stale';historical.error='source_stopped';
    await writeFile(enviFile,JSON.stringify(historical));
    const stopped=await (await fetch(base+'api/runtime/envi')).json();
    assert.equal(stopped.error,'source_stopped');
    assert.equal(stopped.snapshot.source_id,'a2a:crucible-win-17:envi-personal');
    assert.equal((await fetch(endpoint,{method:'POST'})).status,405);
    console.log('PASS: Tecplot HTTP identity, missing/live/stale/invalid states and stopped ENVI history remain independent.');
  });

}finally{
  for(const path of [pending,stateFile,altiumFile,enviFile,tecplotFile]){
    await unlink(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
  }
  await rmdir(directory);
}
