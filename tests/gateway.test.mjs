import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {startServer} from '../bin/serve.mjs'
import * as core from '../lib/index.mjs'

async function host(t) {
  const dir=mkdtempSync(join(tmpdir(),'coyde-gateway-'))
  const runner={
    info:{codex:{available:true},zcode:{available:true}},
    run:async({phase})=>JSON.stringify(phase==='work'?{summary:'子任务完成',files:[{path:'result.txt',content:'hello'}]}:
      {verdict:'pass',summary:'结果已核对'})
  }
  const server=await startServer({dir,port:0,runner})
  t.after(async()=>{
    await server.shutdown()
    rmSync(dir,{recursive:true,force:true})
  })
  return server.address().port
}
const project={
  title:'协议测试',brief:'从 Agent 派任务',lead:'codex',workers:['zcode'],
  tasks:[{id:'doc',title:'写文档',task:'给出结论',criterion:'可追溯',owner:'zcode',after:[]}]
}

test('the MCP gateway receives a draft, refuses unapproved execution and returns reviewed results to the supervisor',async t=>{
  assert.equal(typeof core.gateway,'function')
  const port=await host(t)
  const normal=core.gateway({port})
  const active=core.gateway({port,allowRun:true})
  await assert.rejects(normal('coyde_dispatch',{...project,run:true}),/allow-run/)
  assert.deepEqual((await normal('coyde_status',{})).jobs,[])
  const draft=await normal('coyde_dispatch',project)
  assert.equal(draft.status,'draft')
  await assert.rejects(normal('coyde_start',{id:draft.id,revision:draft.revision}),/allow-run/)
  await active('coyde_start',{id:draft.id,revision:draft.revision})
  const result=await normal('coyde_wait',{id:draft.id,seconds:2})
  assert.equal(result.status,'ready')
  assert.equal(result.tasks[0].output.files[0].content,'hello')
  assert.equal(result.review.summary,'结果已核对')
  assert.equal((await active('coyde_dispatch',{...project,run:true})).status,'queued')
  await assert.rejects(active('coyde_accept',{id:draft.id}),/工具/)
  await assert.rejects(active('coyde_foo',{}),/工具/)
  assert.throws(()=>core.gateway({port:'3000/elsewhere'}),/端口/)
})

test('stdio MCP initialization, discovery, ping and tools/call exchange correctly framed JSON-RPC',async t=>{
  assert.equal(typeof core.gateway,'function')
  const port=await host(t)
  const child=spawn(process.execPath,[fileURLToPath(new URL('../bin/mcp.mjs',import.meta.url)),'--port',String(port)],{windowsHide:true,stdio:'pipe'})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  let output=''
  child.stdout.setEncoding('utf8').on('data',s=>{output+=s})
  const rows=[
    {id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'controller',version:'1.0'}}},
    {method:'notifications/initialized'},
    {id:2,method:'tools/list'},
    {id:3,method:'tools/call',params:{name:'coyde_dispatch',arguments:project}},
    {id:4,method:'ping'},
    {id:5,method:'other'},
    {id:6,method:'tools/call',params:{name:'coyde_status',arguments:{}}},
  ]
  child.stdin.end(rows.map(r=>JSON.stringify({...r,jsonrpc:'2.0'})).join('\n')+'\n')
  const [code]=await once(child,'close')
  assert.equal(code,0)
  const replies=output.trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(replies.length,6)
  const get=id=>replies.find(r=>r.id===id)
  assert.equal(get(1).result.protocolVersion,'2025-06-18')
  assert.equal(get(1).result.serverInfo.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version)
  assert.ok(get(2).result.tools.some(t=>t.name==='coyde_dispatch'&&t.inputSchema.type==='object'))
  assert.equal(JSON.parse(get(3).result.content[0].text).status,'draft')
  assert.deepEqual(get(4).result,{})
  assert.equal(get(5).error.code,-32601)
  assert.equal(JSON.parse(get(6).result.content[0].text).jobs.length,1)
})

test('terminal dispatcher reads a JSON job from stdin and can follow a job to review',async t=>{
  assert.equal(typeof core.gateway,'function')
  const port=await host(t)
  async function run(args,input='') {
    const child=spawn(process.execPath,[fileURLToPath(new URL('../bin/dispatch.mjs',import.meta.url)),'--port',String(port),...args],{windowsHide:true,stdio:'pipe'})
    let output='',stderr=''
    child.stdout.on('data',chunk=>{output+=chunk})
    child.stderr.on('data',chunk=>{stderr+=chunk})
    child.stdin.end(input)
    const [code]=await once(child,'close')
    assert.equal(code,0,stderr)
    return JSON.parse(output)
  }
  const a=await run(['submit','--run','--wait'],JSON.stringify(project))
  assert.equal(a.status,'ready')
  assert.match(a.review.summary,/核对/)
  assert.equal((await run(['get',a.id])).id,a.id)
  const receipt=await run(['verify',a.id,String(a.revision)],JSON.stringify({outcome:'fail',summary:'sample check failed',taskId:'doc'}))
  assert.equal(receipt.status,'changes')
  assert.equal(receipt.verification.summary,'sample check failed')
  await assert.rejects(core.gateway({port,allowRun:true})('coyde_verify',{id:a.id,revision:receipt.revision,outcome:'pass',summary:'unsupported'}),/工具/)
})

test('a pending wait never blocks cancellation over the same MCP connection',{timeout:6000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'coyde-mcp-stop-'))
  const runner={info:{codex:{available:true},zcode:{available:true}},run:({signal})=>new Promise(resolve=>{
    signal.addEventListener('abort',()=>resolve('null'),{once:true})
  })}
  const server=await startServer({dir,port:0,runner})
  const port=server.address().port
  const child=spawn(process.execPath,[fileURLToPath(new URL('../bin/mcp.mjs',import.meta.url)),'--port',String(port),'--allow-run'],{windowsHide:true,stdio:'pipe'})
  t.after(async()=>{if(child.exitCode===null)child.kill();await server.shutdown();rmSync(dir,{recursive:true,force:true})})
  const job=await core.gateway({port,allowRun:true})('coyde_dispatch',{...project,run:true})
  let output=''
  child.stdout.setEncoding('utf8').on('data',s=>{output+=s})
  const requests=[
    {id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},
    {method:'notifications/initialized'},
    {id:2,method:'tools/call',params:{name:'coyde_wait',arguments:{id:job.id,seconds:1}}},
    {id:3,method:'tools/call',params:{name:'coyde_cancel',arguments:{id:job.id}}},
  ]
  child.stdin.end(requests.map(r=>JSON.stringify({...r,jsonrpc:'2.0'})).join('\n')+'\n')
  await once(child,'close')
  const replies=output.trim().split('\n').map(line=>JSON.parse(line))
  const waited=JSON.parse(replies.find(x=>x.id===2).result.content[0].text)
  assert.equal(waited.status,'cancelled')
})

test('requesting an unavailable CLI does not leave untracked drafts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'coyde-offline-'))
  const server=await startServer({dir,port:0})
  t.after(async()=>{await server.shutdown();rmSync(dir,{recursive:true,force:true})})
  const call=core.gateway({port:server.address().port,allowRun:true})
  await assert.rejects(call('coyde_dispatch',{...project,run:true}),/执行端/)
  assert.deepEqual((await call('coyde_status')).jobs,[])
})
