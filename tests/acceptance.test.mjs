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
    return JSON.stringify(req.phase==='work'?{summary:'Export',files:[{path:'cases.json',content:outputs.shift()}]}:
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
