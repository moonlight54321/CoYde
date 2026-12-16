import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBridge} from '../lib/bridge.mjs'
import * as contracts from '../lib/dispatch-plan.mjs'

const ref=({id,revision})=>({id,revision,confirm:true})
const brief={mode:'native',title:'Main only',brief:'unique-brief-here',context:'whole-team-log',checkPlan:false}
const task=(id,after=[])=>({id,title:'任务 '+id,task:'make-'+id,criterion:'check-'+id,owner:'zcode',after})
const plan=[task('a'),task('b'),task('c',['b'])]
const ok=({phase,task:t})=>JSON.stringify(phase==='work'?{summary:'done-'+t.id}:phase==='plan'?{tasks:plan}:{verdict:'pass',summary:'ok'})
function setup(t,run=ok){
  const root=mkdtempSync(join(tmpdir(),'coyde-pair-'))
  const service=createBridge(root,{parallel:4,runner:{info:{codex:{available:true},zcode:{available:true}},run}})
  t.after(async()=>{await service.close();rmSync(root,{recursive:true,force:true})})
  return service
}

test('the default pair gives a single lead two decisions, and one deputy one small packet at a time',async t=>{
  let parallel=0,high=0
  const log=[]
  const service=setup(t,async req=>{
    log.push(req)
    high=Math.max(high,++parallel)
    await new Promise(r=>setImmediate(r))
    parallel--
    return ok(req)
  })
  const job=service.create(brief)
  assert.equal(job.strategy,'pair')
  assert.equal(job.lead,'codex')
  assert.deepEqual(job.workers,['zcode'])
  assert.equal(job.maxTasks,3)
  service.start(ref(job));await service.idle()
  const result=service.get(job.id)
  assert.equal(result.status,'ready')
  assert.deepEqual(log.map(x=>x.agent),['codex','zcode','zcode','zcode','codex'])
  assert.equal(high,1)
  assert.match(log[0].prompt,/whole-team-log/)
  assert.match(log[0].prompt,/最多 3/)
  for(const req of log.slice(1,-1))assert.doesNotMatch(req.prompt,/unique-brief-here|whole-team-log|Main only/)
  assert.doesNotMatch(log[2].prompt,/make-a|done-a|make-c/)
  assert.match(log[3].prompt,/done-b/)
  assert.doesNotMatch(log[3].prompt,/done-a/)
  assert.match(log[4].prompt,/unique-brief-here/)
  assert.match(log[4].prompt,/done-a/)
  assert.equal(result.meter.lead.calls,2)
  assert.equal(result.meter.deputy.calls,3)
  assert.ok(result.meter.deputy.chars>0)
})

test('pair cannot silently hire a second worker or exceed the operator budget; team is explicit',async t=>{
  const service=setup(t)
  const second=service.create({...brief,lead:'zcode'})
  assert.deepEqual(second.workers,['codex'])
  assert.throws(()=>service.create({...brief,strategy:'pair',workers:['codex','zcode']}),/副手/)
  assert.throws(()=>service.create({...brief,strategy:'pair',workers:['codex']}),/副手/)
  assert.throws(()=>service.create({...brief,strategy:'twins'}),/协作/)
  assert.throws(()=>service.create({...brief,tasks:plan,maxTasks:1}),/上限/)
  for(const maxTasks of [0,1.1,'2',7])assert.throws(()=>service.create({...brief,maxTasks}),/上限/)
  const job=service.create({...brief,maxTasks:2})
  service.start(ref(job));await service.idle()
  const result=service.get(job.id)
  assert.equal(result.status,'awaiting')
  assert.match(result.error,/上限/)
  assert.equal(result.meter.deputy.calls,0)
  assert.throws(()=>service.approve(ref(result)),/上限/)
  service.approve({...ref(result),tasks:plan.slice(0,2)})
  await service.idle()
  assert.equal(service.get(job.id).status,'ready')
  assert.equal(service.create({...brief,workers:['zcode','codex']}).strategy,'team')
})

test('operator may explicitly share full materials with the deputy',async t=>{
  const log=[]
  const service=setup(t,req=>{log.push(req);return ok(req)})
  const job=service.create({...brief,shareContext:true,tasks:[task('a')]})
  service.start(ref(job));await service.idle()
  assert.match(log[0].prompt,/unique-brief-here/)
  assert.match(log[0].prompt,/whole-team-log/)
  assert.equal(service.get(job.id).meter.lead.calls,1)
})

test('role-specific plan schemas do not mutate shared defaults',()=>{
  const {dispatchSchema,responseSchemas}=contracts
  const owners=schema=>schema.properties.tasks.items.properties.owner.enum
  assert.deepEqual(owners(dispatchSchema('plan',['deputy'])),['deputy'])
  assert.deepEqual(owners(dispatchSchema('plan',['codex'])),['codex'])
  assert.deepEqual(owners(responseSchemas.plan),['codex','zcode'])
  assert.deepEqual(dispatchSchema('work'),responseSchemas.work)
})
