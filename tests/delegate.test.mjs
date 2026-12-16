import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {startServer} from '../bin/serve.mjs'
import {gateway} from '../lib/gateway.mjs'
import {connector} from '../lib/connect.mjs'

const payload={title:'One',task:'Write one file',criterion:'Return text',paths:['one.txt'],id:'file',materials:'Approved spec only'}
const good=phase=>JSON.stringify(phase==='work'?{summary:'Created',files:[{path:'one.txt',content:'hello'}],checks:[],risks:[]}:
  {verdict:'pass',summary:'Reviewed',issues:[],rework:null})
const ref=({id,revision})=>({id,revision})
const pass=job=>({...ref(job),verdict:'pass',summary:'Checked content',issues:[]})
async function setup(t,options={}){
  const dir=mkdtempSync(join(tmpdir(),'coyde-delegate-'))
  const calls=[]
  const runner={info:{codex:{available:true},zcode:{available:true}},run:async r=>{calls.push(r);return good(r.phase)}}
  const server=await startServer({dir,port:0,runner,direct:true,providerCall:async r=>{
    calls.push(r);return {text:good(r.phase)}
  },...options})
  t.after(async()=>{await server.shutdown();rmSync(dir,{recursive:true,force:true})})
  const port=server.address().port
  const origin='http://127.0.0.1:'+port
  const post=async(op,fields={},expected=200)=>{
    const response=await fetch(origin+'/api',{method:'POST',headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({action:'bridge',op,...fields})})
    const body=await response.json()
    assert.equal(response.status,expected,body.error)
    return body
  }
  return {port,post,calls,as:agent=>gateway({port,as:agent,allowRun:true})}
}

test('only the originating MCP session may review; no extra lead process, no implicit acceptance',async t=>{
  for(const who of ['codex','zcode']){
    const {calls,post,as,port}=await setup(t)
    const own=as(who),other=as(who)
    await assert.rejects(gateway({port,allowRun:true})('coyde_delegate',payload),/会话/)
    await assert.rejects(own('coyde_dispatch',{...payload,run:true}),/会话/)
    const job=await own('coyde_delegate',{...payload,lead:'override',workers:['shell'],autoRework:true,session:'spoofed'})
    const result=await own('coyde_wait',{id:job.id,seconds:2})
    assert.equal(result.status,'decision')
    assert.equal(result.authority,'session')
    assert.equal(result.lead,who)
    assert.equal(result.autoRework,false)
    assert.equal(result.tasks[0].output.files[0].content,'hello')
    assert.equal(result.meter.lead.calls,0)
    assert.equal(calls.length,1)
    assert.equal(calls[0].agent,who==='codex'?'zcode':'codex')
    assert.match(calls[0].prompt,/Approved spec only/)
    assert.doesNotMatch(JSON.stringify(result),/sessionKey|ownerHash|spoofed/)
    await post('accept',ref(result),400)
    await assert.rejects(other('coyde_decide',pass(result)),/原会话/)
    await post('decide',pass(result),400)
    await assert.rejects(own('coyde_decide',{...pass(result),revision:1}),/版本/)
    const ready=await own('coyde_decide',pass(result))
    assert.equal(ready.status,'ready')
    await assert.rejects(own('coyde_decide',pass(ready)),/状态/)
    await assert.rejects(own('coyde_accept',ref(ready)),/未知工具/)
    assert.equal((await post('accept',ref(ready))).status,'accepted')
    assert.equal(calls.length,1)
  }
})
test('rework stays with the session and is charged only when explicitly requested',async t=>{
  const {calls,as}=await setup(t)
  const call=as('codex')
  const job=await call('coyde_delegate',payload)
  const read=()=>call('coyde_wait',{id:job.id,seconds:2})
  const first=await read()
  const changes=await call('coyde_decide',{...ref(first),verdict:'revise',summary:'needs changes',feedback:'improve'})
  assert.equal(changes.status,'changes')
  assert.equal(changes.review.rework.taskId,'file')
  assert.equal(calls.length,1)
  const input={...ref(changes),taskId:'file',feedback:'improve'}
  await assert.rejects(as('zcode')('coyde_rework',input),/原会话/)
  await call('coyde_rework',input)
  const second=await read()
  assert.equal(second.status,'decision')
  assert.equal(second.tasks[0].attempts,2)
  assert.match(calls[1].prompt,/improve/)
  assert.equal((await call('coyde_decide',pass(second))).status,'ready')
  assert.equal(calls.length,2)
})
test('a lost session leaves deliverables recoverable; an operator may explicitly pay for a local review',async t=>{
  const {calls,post,as}=await setup(t)
  const call=as('zcode')
  const job=await call('coyde_delegate',payload)
  const result=await call('coyde_wait',{id:job.id,seconds:2})
  assert.ok((await post('bundle',ref(result))).name.includes('unreviewed'))
  await post('localReview',ref(result),400)
  assert.equal(calls.length,1)
  await post('localReview',{...ref(result),confirm:true})
  const ready=await call('coyde_wait',{id:job.id,seconds:2})
  assert.equal(ready.authority,'model')
  assert.equal(ready.status,'ready')
  assert.equal(calls.length,2)
  assert.deepEqual(calls.map(c=>[c.agent,c.phase]),[['codex','work'],['zcode','review']])
})
test('an existing client may send a single task to just the configured budget API model',async t=>{
  const {calls,as,post}=await setup(t,{runner:null})
  const call=as('codex')
  await post('save',{action:'providers',lead:{provider:'deepseek',apiKey:'synthetic-key'}})
  const job=await call('coyde_delegate',{...payload,mode:'api'})
  const result=await call('coyde_wait',{id:job.id,seconds:2})
  assert.equal(result.originAgent,'codex')
  assert.equal(result.tasks[0].owner,'deputy')
  assert.equal(result.status,'decision')
  assert.equal((await call('coyde_decide',pass(result))).status,'ready')
  assert.equal(calls.length,1)
  assert.equal(calls[0].model,result.routes.deputy.model)
})
test('session tool exposure is opt-in and client-specific',()=>{
  assert.throws(()=>connector({session:true}),/allow-run/)
  const result=connector({session:true,allowRun:true})
  assert.match(result.codex,/"--as","codex"/)
  assert.deepEqual(JSON.parse(result.zcode).mcpServers.coyde.args.slice(-2),['--as','zcode'])
  assert.throws(()=>gateway({as:'codex'}),/allow-run/)
  assert.throws(()=>gateway({as:'zsh',allowRun:true}),/会话/)
})

test('session-scoped run controls cannot cancel or rework unrelated desktop projects',async t=>{
  const {post,as}=await setup(t)
  const draft=await post('create',{mode:'native',title:'Outside',brief:'Desktop draft'})
  await assert.rejects(as('codex')('coyde_cancel',ref(draft)),/原会话/)
  assert.equal((await post('get',{id:draft.id})).status,'draft')
})
