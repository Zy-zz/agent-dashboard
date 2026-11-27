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
    for(const path of ['missing','Cargo.toml','src/app.js','api/runtime','api/runtime/altium'])assert.equal((await fetch(base+path)).status,404,path);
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
    const fortySeconds=new Date(Date.now()-40_000);
    await utimes(altiumFile,fortySeconds,fortySeconds);
    assert.equal((await (await fetch(endpoint)).json()).status,'live');
    const sixtyFiveSeconds=new Date(Date.now()-65_000);
    await utimes(altiumFile,sixtyFiveSeconds,sixtyFiveSeconds);
    assert.equal((await (await fetch(endpoint)).json()).status,'stale');
    const vasp=await fetch(base+'api/runtime');
    assert.equal(vasp.status,503);
    assert.equal((await vasp.json()).error,'state_invalid');
    assert.equal((await fetch(endpoint,{method:'POST'})).status,405);
    console.log('PASS: Optional Altium runtime route serves its own validated state independently of VASP.');
  });
}finally{
  for(const path of [pending,stateFile,altiumFile]){
    await unlink(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
  }
  await rmdir(directory);
}
