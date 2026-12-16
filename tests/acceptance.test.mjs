import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBridge} from '../lib/bridge.mjs'
import {bundle} from '../lib/bundle.mjs'
const task={id:'cases',owner:'zcode',title:'Create cases',task:'Write cases',criterion:'Respect all types',paths:['cases.json']}
const project={mode:'native',title:'Data contract',brief:'Produce cases in JSON',tasks:[task],reference:{path:'cases.json',content:'[[-1,"invalid"],["50","invalid"]]'}}
const ref=job=>({id:job.id,revision:job.revision,confirm:true})
function setup(t,outputs){
  const root=mkdtempSync(join(tmpdir(),'coyde-json-'))
  const calls=[]
  const service=createBridge(root,{runner:{info:{codex:{available:true},zcode:{available:true}},run:async req=>{
    calls.push(req)
    return JSON.stringify(req.phase==='work'?{summary:'Export',files:[{path:req.task.paths[0],content:outputs.shift()}]}:
      {summary:'Looks good',verdict:'pass',issues:[]})
  }}})
  t.after(async()=>{await service.close();rmSync(root,{recursive:true,force:true})})
  const submit=async input=>{
    const job=service.create(input)
    service.start(ref(job));await service.idle()
    return service.get(job.id)
  }
  return {service,submit,calls,root}
}
test('a local reference vetoes a lead pass on a string/number mismatch and can only be satisfied by new files',async t=>{
  const {service,submit,calls}=setup(t,['[["-1","invalid"],["50","invalid"]]',project.reference.content])
  let result=await submit(project)
  assert.equal(result.status,'changes')
  assert.equal(result.comparison.outcome,'fail')
  assert.equal(result.comparison.taskId,'cases')
  assert.equal(result.review.rework.taskId,'cases')
  assert.equal(result.review.verdict,'revise')
  result=service.verify({...ref(result),outcome:'pass',summary:'incorrect manual confirmation'})
  assert.equal(result.status,'changes')
  assert.throws(()=>service.accept(ref(result)))
  assert.throws(()=>service.recheck(ref(result)),/对照/)
  service.rework({...ref(result),...result.review.rework})
  await service.idle()
  result=service.get(result.id)
  assert.equal(result.status,'ready')
  assert.equal(result.comparison.outcome,'pass')
  assert.equal(result.previous.comparison.outcome,'fail')
  assert.equal(calls.length,4)
  const archive=Buffer.from(bundle(result).base64,'base64')
  assert.ok(archive.includes('comparison'))
  const old=service.restore(ref(result))
  assert.equal(old.comparison.outcome,'fail')
  assert.equal(old.status,'changes')
})
test('JSON object member order and insignificant whitespace do not count; array order, numeric types and syntax do',async t=>{
  const data='[{"z":10,"a":[true,null,"word"]}]'
  const {submit}=setup(t,[' [ { "a" : [true, null, "word"], "z" : 10 } ] ','[{"z":10,"a":[null,true,"word"]}]','[{"z":"10","a":[true,null,"word"]}]','[] trailing','[{"z":8,"z":10,"a":[true,null,"word"]}]'])
  for(const status of ['ready','changes','changes','changes','changes']){
    const result=await submit({...project,reference:{path:'cases.json',content:data}})
    assert.equal(result.status,status)
  }
})
test('reference text never reaches prompts, stored job or bundle, one authorized retry stays bounded',async t=>{
  const {submit,root,calls}=setup(t,['[]','[]'])
  const secret='holdout-not-for-the-model'
  const job=await submit({...project,autoRework:true,reference:{path:'cases.json',content:JSON.stringify([secret])}})
  assert.equal(job.status,'changes')
  assert.equal(job.autoReworkUsed,true)
  assert.equal(calls.length,4)
  assert.ok(job.reference.digest.length===64)
  assert.ok(!JSON.stringify(job).includes(secret))
  assert.ok(!calls.some(req=>req.prompt.includes(secret)))
  assert.ok(!readFileSync(join(root,'bridge.sqlite')).includes(secret))
  assert.ok(!Buffer.from(bundle(job).base64,'base64').includes(secret))
})
test('bad baselines fail before any provider call and a missing artifact cannot pass',async t=>{
  const {service,submit,calls}=setup(t,['[]'])
  const path='cases.json'
  for(const reference of [{path:'../checks.json',content:'[]'},{path:'checks.exe',content:'[]'},{path,content:'{} x'},
    {path,content:'[9007199254740993]'},{path,content:'[1e3000]'}, {path,content:'{"a":2,"a":3}'},
    {path,content:'['.repeat(100)+'0'+']'.repeat(100)}, {path,content:'a'.repeat(64001)},{path,digest:'bad'}]){
    assert.throws(()=>service.create({...project,reference}))
  }
  assert.equal(calls.length,0)
  const job=await submit({...project,reference:{path:'elsewhere.json',content:'[]'}})
  assert.equal(job.status,'changes')
  assert.match(job.comparison.reason,/未交付/)
})

test('reuse only delivered rows and request one new lead review with fresh acceptance evidence',async t=>{
  const original='[[0,"fast"],[1,"fast"],[-1,"invalid"],["50","invalid"]]'
  const {service,submit,calls}=setup(t,[original])
  let job=await submit({...project,requireVerification:true})
  assert.equal(job.status,'changes')
  job=service.verify({...ref(job),outcome:'fail',taskId:'cases',summary:'four instead of two'})
  for(const order of [null,[],[1,0],[0,0],[3,2],[2,7],['2',3],[-1,3],[2],['anything']]){
    assert.throws(()=>service.reorder({...ref(job),order}))
  }
  const order=[2,3]
  assert.throws(()=>service.reorder({...ref(job),order,confirm:false}),/确认/)
  assert.throws(()=>service.reorder({...ref(job),order,revision:job.revision-1}),/版本/)
  assert.equal(service.get(job.id).revision,job.revision)
  assert.equal(calls.length,2)
  service.reorder({...ref(job),order})
  await service.idle()
  job=service.get(job.id)
  assert.deepEqual(calls.map(c=>c.phase),['work','review','review'])
  assert.equal(job.tasks[0].attempts,1)
  assert.equal(job.meter.deputy.calls,1)
  assert.equal(job.meter.lead.calls,2)
  assert.equal(job.tasks[0].output.files[0].content,project.reference.content)
  assert.equal(job.previous.tasks[0].output.files[0].content,original)
  assert.equal(job.comparison.outcome,'pass')
  assert.equal(job.status,'ready')
  assert.ok(job.events.some(e=>e.kind==='reordered'))
  assert.ok(Buffer.from(bundle(job).base64,'base64').includes('localReorder'))
  assert.equal(job.verification,null)
  assert.throws(()=>service.accept(ref(job)),/测试/)
  const restored=service.restore(ref(job))
  assert.equal(restored.tasks[0].output.files[0].content,original)
  assert.equal(restored.tasks[0].localReorder,undefined)
  assert.equal(restored.verification.summary,'four instead of two')
  assert.equal(restored.comparison.outcome,'fail')
})

test('never silently change a task with dependent deliveries',async t=>{
  const {service,submit,calls}=setup(t,['[1,2]','[2,1]'])
  const job=await submit({...project,reference:{path:'cases.json',content:'[2]'},tasks:[
    task,{...task,id:'dependent',after:['cases'],paths:['downstream.json']}
  ]})
  assert.equal(job.status,'changes')
  assert.throws(()=>service.reorder({...ref(job),order:[1]}))
  assert.equal(calls.length,3)
})

test('the lead receives only the check outcome and existing file identity, never the digest or hidden data',async t=>{
  const {service,submit,calls}=setup(t,['[true]',project.reference.content,'[]'])
  const first=await submit(project)
  service.rework({...ref(first),taskId:'cases',feedback:'Keep all inputs'})
  await service.idle()
  const messages=calls.map(call=>JSON.parse(call.prompt.split('\n').at(-1)))
  assert.deepEqual(messages.map(m=>m.jsonCheck),[undefined,{path:'cases.json',outcome:'fail'},undefined,{path:'cases.json',outcome:'pass'}])
  assert.ok(!calls.some(c=>c.prompt.includes(first.reference.digest)))
  const missing=await submit({...project,reference:{path:'private-check-needle.json',content:'[false]'}})
  assert.equal(missing.comparison.outcome,'fail')
  assert.ok(!calls.some(c=>c.prompt.includes('private-check-needle')))
})
