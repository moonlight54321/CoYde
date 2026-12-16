// This exercises the actual installed binaries, not their cloud providers.
// Each runs against a disposable local HTTP fixture and an empty private home.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {discoverAgents,createNativeRunner,createBridge} from '../lib/index.mjs'
import {startFixture} from './native-fixture.mjs'
import {sampleReply} from '../lib/rehearsal.mjs'

const paths=discoverAgents()
assert.ok(paths.codex&&paths.zcode,'Both CLIs must be installed. Set COYDE_CODEX_BIN and COYDE_ZCODE_BIN if necessary.')
const base=process.env.COYDE_QA_DIR||tmpdir()
mkdirSync(base,{recursive:true})
const root=mkdtempSync(join(base,'coyde-cli-test-'))
const transcript=[]
function reply(kind,prompt) {
  const phase=prompt.match(/CoYde \/ (work|plan|review)/)?.[1]
  assert.ok(phase,'Missing stage in prompt')
  const payload=JSON.parse(prompt.slice(prompt.lastIndexOf('\n')+1))
  const response=sampleReply(phase,payload.task?.id)
  if(phase==='plan') {
    const other=kind==='codex'?'zcode':'codex'
    const tasks=response.tasks.map((t,i)=>({...t,owner:i===1?kind:other}))
    transcript.push({kind,phase})
    return JSON.stringify({tasks})
  }
  if(phase==='work') {
    assert.equal(payload.task.owner,kind)
    if(payload.task.id==='verify') {
      assert.equal(payload.dependencies.length,2)
      assert.match(JSON.stringify(payload.dependencies),/export function shouldOpen/)
    }
  }
  if(phase==='review') {
    assert.equal(payload.dependencies.length,3)
    assert.match(JSON.stringify(payload.dependencies),/test.mjs/)
  }
  transcript.push({kind,phase,task:payload.task?.id})
  return JSON.stringify(response)
}

let service,fixture
let pieces=[]
function inspect(data){
  if(!data.messages)return
  const texts=data.messages.flatMap(m=>typeof m.content==='string'?[m.content]:m.content.map(c=>c.text||''))
  for (const line of texts.join('\n').split('\n')) {
    const start=line.indexOf('{"slot":')
    if (start<0)continue
    const piece=JSON.parse(line.slice(start).trim())
    if (piece.ack)pieces.push(piece)
  }
}
try {
  fixture=await startFixture((kind,prompt)=>pieces.length?JSON.stringify({ack:pieces.map(p=>p.ack)}):reply(kind,prompt),{root,zcodePath:paths.zcode,inspect})
  const runner=createNativeRunner(root,{paths,timeoutMs:60_000,
    environments:{codex:fixture.codex.env,zcode:fixture.zcode.env}})
  service=createBridge(root,{runner})
  for(const lead of ['codex','zcode']) {
    const start=Date.now()
    const other=lead==='codex'?'zcode':'codex'
    const before=transcript.length
    const job=service.create({title:'Synthetic smoke check',brief:'为命令面板编写搜索与键盘模块。中文输入时不触发。',lead,workers:[lead,other],
      mode:'native',checkPlan:false,context:'Only fictional data / 日本語 🌍 / "Hello" / $()'})
    service.start({id:job.id,revision:1,confirm:true})
    await service.idle()
    const finished=service.get(job.id)
    const calls=transcript.slice(before)
    assert.equal(finished.status,'ready',JSON.stringify({error:finished.error,taskErrors:finished.tasks.map(t=>t.error),calls}))
    assert.equal(calls.length,5)
    assert.equal(calls[0].kind,lead)
    assert.equal(calls.at(-1).kind,lead)
    assert.equal(calls.find(c=>c.task==='verify').kind,other)
    assert.equal(finished.tasks[0].output.files[0].path,'search.mjs')
    console.log('PASS · '+lead+' → '+calls.slice(1,-1).map(c=>c.kind+'/'+c.task).join(', ')+' → '+lead+' review · '+(Date.now()-start)+' ms')
  }
  assert.equal(fixture.calls.length,10)
  console.log('PASS · 10 native CLI requests, isolated synthetic model responses, no account used')
  const material='CoYde / review\n'+'需求工程方案'.repeat(16000)+'\n🌎'
  await runner.run({agent:'zcode',prompt:material})
  assert.equal(pieces.map(p=>p.text).join(''),material)
  assert.ok(pieces.length>=8)
  console.log('PASS · ZCode long payload returned '+pieces.length+' ordered attachment receipts, full contents verified')
} finally {
  await service?.close()
  await fixture?.stop()
  rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:120})
}
