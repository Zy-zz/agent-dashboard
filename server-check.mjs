import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const binary=join(root,'target','release',process.platform==='win32'?'agent-dashboard.exe':'agent-dashboard');
const directory=await mkdtemp(join(tmpdir(),'agent-dashboard-http-'));
const child=spawn(binary,['--bind','127.0.0.1:0'],{cwd:directory,stdio:['ignore','pipe','pipe']});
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
  for(const path of ['missing','Cargo.toml','src/app.js'])assert.equal((await fetch(base+path)).status,404,path);
  assert.equal((await fetch(base,{method:'POST'})).status,405);
  console.log('PASS: Rust HTTP assets, MIME types, HEAD, 404/405 and operation without an asset directory.');
}finally{
  clearTimeout(timer);lines.close();
  if(child.pid&&child.exitCode===null&&child.signalCode===null){
    const exited=once(child,'exit');child.kill();await exited;
  }
  await rm(directory,{recursive:true,force:true});
}
