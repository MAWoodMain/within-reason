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
    if (req.url==='/api/v1/monitor/feedback/7') return res.end(JSON.stringify({writable:true,
      issue:{id:7,revision:3},draft:{title:'Possible CPU regression',body:'Review\n<!-- within-reason-feedback-7 -->'}}));
    if (req.url==='/api/v1/monitor/backups') return res.end(JSON.stringify(body?{queued:true}:{revision:3,points:[{id:1720000000000}]}));
    if (req.url==='/api/v1/agents/map-cache') return res.end(JSON.stringify({maps:[{file:'map.sd7'}]}));
    if (req.url==='/api/v1/agents/me') return res.end(JSON.stringify({agent:{scopes:scale?['workers.scale']:[]}}));
    res.end(JSON.stringify(body?{queued:true}:{rules:{mcp:enabled},scopes:['automation.request','releases.deploy','releases.rollback']}));
  }).listen(0,'127.0.0.1');
  t.after(()=>{server.close();rmSync(dir,{recursive:true});});
  await once(server,'listening');
  const base=dir+'/within-reason/cli';
  mkdirSync(base,{recursive:true});
  writeFileSync(base+'/session.json',JSON.stringify({site:'http://127.0.0.1:'+server.address().port,token:'fixture'}),{mode:0o600});
  const run=(args,input='')=>{
    let child;
    const p=new Promise((resolve,reject)=>{
      child=execFile(process.execPath,['scripts/wr.mjs',...args],{env:{XDG_CONFIG_HOME:dir,PATH:dir}},(e,out)=>e?reject(e):resolve(out.trim().split('\n').map(line=>JSON.parse(line))));
    });
    child.stdin.end(input);
    return p;
  };
  for(const action of ['restore','verify','test']){
    await run(['backups',action,'1720000000000','--json']);
    assert.deepEqual(requests.pop(),['/api/v1/monitor/backups',{action,id:1720000000000,revision:3}]);
    assert.deepEqual(requests.pop(),['/api/v1/monitor/backups',null]);
  }
  await run(['backups','policy','--revision','3','--quarters','96','--hours','168','--days','30','--weeks','12','--months','12','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/backups',{action:'policy',revision:3,policy:{quarters:96,hours:168,days:30,weeks:12,months:12}}]);
  await run(['map-cache','list','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/agents/map-cache',null]);
  for(const action of ['verify','download']){
    await run(['map-cache',action,'map.sd7','--json']);
    assert.deepEqual(requests.pop(),['/api/v1/agents/map-cache',{action,file:'map.sd7'}]);
  }
  await assert.rejects(run(['map-cache','download','../bad.sd7']));
  await run(['map-cache','clear','--confirm','a'.repeat(36),'--json']);
  assert.deepEqual(requests.pop(),['/api/v1/agents/map-cache',{action:'clear',confirm:'a'.repeat(36)}]);
  await run(['notifications','subscribe','alerts','--revision','3','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/notifications',{action:'subscribe',mode:'alerts',revision:3}]);
  await run(['notifications','list','--after','27','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/notifications?after=27',null]);
  await run(['reports','weekly','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/reports?period=weekly',null]);
  // The only executable on the fixture PATH is this local stand-in.
  writeFileSync(dir+'/gh',`#!/bin/sh
[ "$1 $2 $3 $4" = "issue create --repo github.com/MAWoodMain/within-reason" ] || exit 1
read -r first
[ "$first" = Review ] || exit 2
echo https://github.com/MAWoodMain/within-reason/issues/123
`,{mode:0o700});
  const publish=['feedback','publish','7','--revision','3','--json'];
  await assert.rejects(run(publish),/confirm-public/);
  const [created]=await run([...publish,'--confirm-public']);
  assert.equal(created.number,123);
  assert.deepEqual(requests.splice(0).map(([,body])=>body),[null,{id:7,action:'reserve',revision:3},
    {id:7,action:'link',revision:4,number:123}]);
  const sha='a'.repeat(40);
  await run(['deploy',sha,'--revision','7','--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/automation',{action:'request',operation:'deploy',revision:7,sha}]);
  const note='Apply the lobby fix so players can reconnect after a restart.';
  await run(['deploy',sha,'--revision','7','--note',note,'--json']);
  assert.deepEqual(requests.pop(),['/api/v1/monitor/automation',{action:'request',operation:'deploy',revision:7,sha,note}]);
  await run(['remediation','request','backup','--note',note,'--json']);
  assert.deepEqual(requests.pop()[1],{action:'request',operation:'backup',note});
  await assert.rejects(run(['rollback',sha,'--revision','8','--note','   ']));
  const input=['initialize','tools/list','tools/call','tools/call'].map((method,id)=>JSON.stringify({id,method,jsonrpc:'2.0',
    params:{name:id===2?'scale':'request_maintenance',arguments:{action:'lobby',note}}})).join('\n')+'\n';
  const result=await run(['mcp'],input);
  assert.ok(result[1].result.tools.some(t=>t.name==='request_maintenance'));
  assert.equal(result[1].result.tools.some(t=>t.name==='scale'),false);
  assert.equal(result[2].error.code,-32602);
  assert.ok(result[3].result.content);
  assert.equal(requests.at(-1)[1].note,note);
  for (const tool of result[1].result.tools.filter(t=>t.name.startsWith('request_')))
    assert.ok(tool.inputSchema.required.includes('note'));
  const invoke=args=>run(['mcp'],input.split('\n')[0]+'\n'+JSON.stringify({id:1,method:'tools/call',jsonrpc:'2.0',
    params:{name:'request_deploy',arguments:args}})+'\n');
  assert.equal((await invoke({sha,revision:7}))[1].error.code,-32602);
  await invoke({sha,revision:7,note});
  assert.deepEqual(requests.pop()[1],{action:'request',operation:'deploy',revision:7,sha,note});
  assert.equal(requests.filter(([,body])=>body).length,1);
  scale=true;
  const granted=await run(['mcp'],input.split('\n').slice(0,2).join('\n'));
  assert.ok(granted[1].result.tools.some(t=>t.name==='scale'));
  enabled=false;
  assert.equal((await run(['mcp'],input))[1].error.code,-32000);
  assert.equal(requests.filter(([,body])=>body).length,1);
});
