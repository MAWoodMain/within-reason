import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';

test('CLI deploy queues a proposal and MCP checks grants on each tool request',async t=>{
  const dir=mkdtempSync(tmpdir()+'/wr-mcp-');
  const requests=[];
  let enabled=true,scale=false;
  const server=createServer(async(req,res)=>{
    let body='';
    for await (const chunk of req) body+=chunk;
    requests.push([req.url,body?JSON.parse(body):null]);
    res.setHeader('Content-Type','application/json');
    if (req.url==='/api/v1/agents/me') return res.end(JSON.stringify({agent:{scopes:scale?['workers.scale']:[]}}));
    res.end(JSON.stringify(body?{queued:true}:{rules:{mcp:enabled},scopes:['automation.request']}));
  }).listen(0,'127.0.0.1');
  t.after(()=>{server.close();rmSync(dir,{recursive:true});});
  await once(server,'listening');
  const base=dir+'/within-reason/cli';
  mkdirSync(base,{recursive:true});
  writeFileSync(base+'/session.json',JSON.stringify({site:'http://127.0.0.1:'+server.address().port,token:'fixture'}),{mode:0o600});
  const run=(args,input='')=>{
    let child;
    const p=new Promise((resolve,reject)=>{
      child=execFile(process.execPath,['scripts/wr.mjs',...args],{env:{XDG_CONFIG_HOME:dir}},(e,out)=>e?reject(e):resolve(out.trim().split('\n').map(line=>JSON.parse(line))));
    });
    child.stdin.end(input);
    return p;
  };
  await run(['notifications','subscribe','alerts','--revision','3','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/notifications',{action:'subscribe',mode:'alerts',revision:3}]);
  await run(['notifications','list','--after','27','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/notifications?after=27',null]);
  await run(['reports','weekly','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/reports?period=weekly',null]);
  const sha='a'.repeat(40);
  await run(['deploy',sha,'--revision','7','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/automation',{action:'request',operation:'deploy',revision:7,sha}]);
  const input=['initialize','tools/list','tools/call','tools/call'].map((method,id)=>JSON.stringify({id,method,jsonrpc:'2.0',
    params:{name:id===2?'scale':'request_maintenance',arguments:{action:'lobby'}}})).join('\n')+'\n';
  const result=await run(['mcp'],input);
  assert.ok(result[1].result.tools.some(t=>t.name==='request_maintenance'));
  assert.equal(result[1].result.tools.some(t=>t.name==='scale'),false);
  assert.equal(result[2].error.code,-32602);
  assert.ok(result[3].result.content);
  assert.equal(requests.filter(([,body])=>body).length,1);
  scale=true;
  const granted=await run(['mcp'],input.split('\n').slice(0,2).join('\n'));
  assert.ok(granted[1].result.tools.some(t=>t.name==='scale'));
  enabled=false;
  assert.equal((await run(['mcp'],input))[1].error.code,-32000);
  assert.equal(requests.filter(([,body])=>body).length,1);
});
