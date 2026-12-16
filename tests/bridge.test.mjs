import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as core from '../lib/index.mjs'
import {bundle} from '../lib/bundle.mjs'
import {parseAgentJSON} from '../lib/dispatch-plan.mjs'

const plan = [
  {id:'api',title:'解析输入',owner:'zcode',task:'实现解析',criterion:'返回数组',after:[]},
  {id:'spec',title:'撰写规范',owner:'codex',task:'定义格式',criterion:'给一个示例',after:[]},
  {id:'test',title:'回归验证',owner:'zcode',task:'给出测试',criterion:'含空输入',after:['api','spec']},
]
const brief = {mode:'native',title:'输入解析',lead:'codex',workers:['codex','zcode'],brief:'实现一个纯函数',context:'现有接口为 parse',checkPlan:false}
const good = id => ({summary:'完成 '+id,files:[{path:id+'.js',content:'// '+id+'-content'}],checks:['未在本机执行'],risks:[]})
const passed = {verdict:'pass',summary:'结构完整',issues:[]}
const ref = job => ({id:job.id,revision:job.revision,confirm:true})
const runner = run => ({info:{codex:{available:true},zcode:{available:true}},run})
async function setup(t,run) {
  assert.equal(typeof core.createBridge,'function')
  const root=mkdtempSync(join(tmpdir(),'coyde-dispatch-'))
  const service=core.createBridge(root,{runner:runner(run)})
  t.after(async()=>{await service.close();rmSync(root,{recursive:true,force:true})})
  return {root,service}
}

test('one lead issues parallel work, dependants see both outputs, lead reviews before acceptance',async t=>{
  const calls=[]
  let release
  const entered=new Promise(resolve=>{release=resolve})
  const {service}=await setup(t,async ({agent,phase,task,prompt})=>{
    calls.push([agent,phase,task?.id])
    assert.match(prompt,/实现一个纯函数/)
    if(phase==='plan')return JSON.stringify({tasks:plan})
    if(phase==='review'){
      assert.match(prompt,/test-content/)
      return JSON.stringify(passed)
    }
    if(task.id==='api') await entered
    if(task.id==='spec') release()
    if(task.id==='test'){
      assert.match(prompt,/api-content/)
      assert.match(prompt,/spec-content/)
    }
    return JSON.stringify(good(task.id))
  })
  const job=service.create(brief)
  assert.equal(job.status,'draft')
  assert.deepEqual(calls,[])
  assert.throws(()=>service.start({...ref(job),confirm:false}),/确认/)
  service.start(ref(job))
  assert.throws(()=>service.start(ref(job)),/刷新|状态|版本/)
  await service.idle()
  const done=service.get(job.id)
  assert.equal(done.status,'ready',done.error)
  assert.deepEqual(calls,[
    ['codex','plan',undefined],['zcode','work','api'],['codex','work','spec'],
    ['zcode','work','test'],['codex','review',undefined]
  ])
  assert.equal(done.tasks[2].output.files[0].content,'// test-content')
  assert.equal(done.review.summary,'结构完整')
  assert.equal(service.accept(ref(done)).status,'accepted')
  assert.equal(service.list()[0].status,'accepted')
})

test('ZCode may lead Codex workers and the operator may edit the plan before dispatch',async t=>{
  const seen=[]
  const {service}=await setup(t,async({agent,phase,task,prompt})=>{
    seen.push([agent,phase,task?.task])
    if(phase==='plan'){
      assert.match(prompt,/"owner":"codex"/)
      assert.doesNotMatch(prompt,/"owner":"zcode"/)
    }
    return JSON.stringify(phase==='plan'?{tasks:[plan[1]]}:phase==='review'?passed:good(task.id))
  })
  const job=service.create({...brief,lead:'zcode',workers:['codex'],checkPlan:true})
  service.start(ref(job))
  await service.idle()
  const waiting=service.get(job.id)
  assert.equal(waiting.status,'awaiting')
  assert.deepEqual(seen,[['zcode','plan',undefined]])
  assert.throws(()=>service.approve({...ref(waiting),tasks:[plan[0]]}),/指派|执行端/)
  service.approve({...ref(waiting),tasks:[{...plan[1],task:'只需规范'}]})
  await service.idle()
  assert.deepEqual(seen,[['zcode','plan',undefined],['codex','work','只需规范'],['zcode','review',undefined]])
  assert.equal(service.get(job.id).status,'ready')
})

test('invalid dependencies, impersonated tools and personally identifying values never run',async t=>{
  let calls=0
  const {service}=await setup(t,async()=>{calls++})
  for (const tasks of [[],[plan[0],plan[0]],[plan[2]],[{...plan[0],after:['api']}],
    [{...plan[0],after:['spec']},{...plan[1],after:['api']}],[{...plan[0],owner:'shell'}],
    [{...plan[0],id:'../bad'}],Array(7).fill(plan[1])]){
    assert.throws(()=>service.create({...brief,tasks}),/任务|依赖|执行端|指派/)
  }
  assert.throws(()=>service.create({...brief,lead:'exec'}),/主控/)
  const x=service.create({...brief,context:'API_KEY=example-123-secret'})
  assert.doesNotMatch(JSON.stringify(x),/example-123-secret/)
  assert.equal(calls,0)
})

test('failed work blocks dependants but retries never rerun an independent completed task',async t=>{
  const runs=[]
  const {service}=await setup(t,async({task,phase})=>{
    if(phase==='review')return JSON.stringify(passed)
    if(task.id==='api'&&!runs.includes('api')){
      runs.push(task.id)
      throw new Error('network issue D:/private/password')
    }
    runs.push(task.id)
    return JSON.stringify(good(task.id))
  })
  const job=service.create({...brief,tasks:plan})
  service.start(ref(job))
  await service.idle()
  const failed=service.get(job.id)
  assert.equal(failed.status,'failed')
  assert.deepEqual(failed.tasks.map(x=>x.status),['failed','done','blocked'])
  assert.doesNotMatch(JSON.stringify(failed),/private/)
  service.retry(ref(failed))
  await service.idle()
  assert.deepEqual(runs,['api','spec','api','test'])
  assert.equal(service.get(job.id).status,'ready')
})

test('cancelling a running lead discards a late response and persists the cancellation',async t=>{
  let done,signal
  const {root,service}=await setup(t,async req=>{
    signal=req.signal
    return new Promise(resolve=>{done=resolve})
  })
  const job=service.create(brief)
  service.start(ref(job))
  await new Promise(resolve=>setImmediate(resolve))
  service.cancel({id:job.id})
  assert.equal(signal.aborted,true)
  done(JSON.stringify({tasks:plan}))
  await service.idle()
  await service.close()
  const next=core.createBridge(root)
  try {
    assert.equal(next.get(job.id).status,'cancelled')
    assert.deepEqual(next.get(job.id).tasks,[])
  } finally {await next.close()}
})

test('review can request changes and returning one task invalidates only its descendants',async t=>{
  const seen=[]
  let reviews=0
  const {service}=await setup(t,async({task,phase,prompt})=>{
    if(phase==='review')return JSON.stringify(++reviews===1?{verdict:'revise',summary:'缺边界',issues:['空输入']}:passed)
    if(task.id==='api'&&seen.includes('api'))assert.match(prompt,/补充空输入/)
    seen.push(task.id)
    return JSON.stringify(good(task.id))
  })
  const job=service.create({...brief,tasks:plan})
  service.start(ref(job));await service.idle()
  const changes=service.get(job.id)
  assert.equal(changes.status,'changes')
  assert.throws(()=>service.accept(ref(changes)),/状态|复核/)
  service.rework({...ref(changes),taskId:'api',feedback:'补充空输入'})
  await service.idle()
  assert.deepEqual(seen,['api','spec','test','api','test'])
  assert.equal(service.get(job.id).status,'ready')
  assert.equal(service.get(job.id).tasks[0].attempts,2)
})

test('artifacts reject traversal, reserved devices, executable hooks and duplicate names',async t=>{
  let invalid
  const {service}=await setup(t,async({phase})=>JSON.stringify(phase==='review'?passed:{...good('api'),files:invalid}))
  for (const path of ['../escape','C:/secret','name\\x','.git/config','.github/workflows/x.yml','aux.txt','dir/COM1','app.js.','https://x','x:y','./foo']){
    invalid=[{path,content:'x'}]
    const x=service.create({...brief,tasks:[plan[0]]})
    service.start(ref(x));await service.idle()
    assert.equal(service.get(x.id).status,'failed',path)
  }
  invalid=[{path:'src/Test.ts',content:'x'},{path:'src/test.ts',content:'y'}]
  const x=service.create({...brief,tasks:[plan[0]]})
  service.start(ref(x));await service.idle()
  assert.equal(service.get(x.id).status,'failed')
})

test('offline rehearsal never impersonates CLI execution or needs models',async t=>{
  const {service}=await setup(t,async()=>{throw new Error('No external calls')})
  const draft=service.create({mode:'demo'})
  assert.equal(draft.mode,'demo')
  service.start(ref(draft));await service.idle()
  const result=service.get(draft.id)
  assert.equal(result.status,'ready')
  assert.ok(result.tasks.length>=3)
  assert.ok(result.tasks.some(task=>task.output.files.length))
  assert.equal(result.events.some(event=>event.kind==='review'),true)
})

test('conflicting outputs cannot be accepted even when the lead passed them',async t=>{
  const {service}=await setup(t,async({phase,task})=>JSON.stringify(phase==='review'?passed:{
    ...good(task.id),files:[{path:task.id==='api'?'shared.js':'Shared.js',content:'some content'}]
  }))
  const job=service.create({...brief,tasks:plan.slice(0,2)})
  service.start(ref(job));await service.idle()
  const result=service.get(job.id)
  assert.equal(result.status,'changes')
  assert.match(JSON.stringify(result.review.issues),/api.*spec|spec.*api/)
  assert.throws(()=>service.accept(ref(result)),/冲突|状态/)
})

test('a failed rework retains the previous review and every output for explicit recovery',async t=>{
  let reworkInput=''
  const {service}=await setup(t,async({task,phase,prompt})=>{
    if(phase==='review')return JSON.stringify(passed)
    if(task.attempts>1){
      reworkInput=prompt
      throw new Error('test fault')
    }
    return JSON.stringify(good(task.id))
  })
  const job=service.create({...brief,tasks:plan})
  service.start(ref(job));await service.idle()
  const complete=service.get(job.id)
  service.rework({...ref(complete),taskId:'api',feedback:'保留原有接口'})
  await service.idle()
  const failed=service.get(job.id)
  assert.equal(failed.status,'failed')
  assert.match(reworkInput,/api-content/)
  assert.doesNotMatch(reworkInput,/spec-content|test-content/)
  const restored=service.restore(ref(failed))
  assert.equal(restored.status,'ready')
  assert.deepEqual(restored.tasks,complete.tasks)
  assert.deepEqual(restored.review,complete.review)
  assert.ok(restored.revision>failed.revision)
  assert.throws(()=>service.restore(ref(restored)),/恢复|上一版/)
})

test('automatic planning knows the leader and pauses for correction when it misses a cross-agent assignment',async t=>{
  let input
  const {service}=await setup(t,async({phase,prompt})=>{
    input=prompt
    return JSON.stringify(phase==='plan'?{tasks:[plan[1]]}:passed)
  })
  const job=service.create(brief)
  service.start(ref(job));await service.idle()
  const result=service.get(job.id)
  assert.equal(result.status,'awaiting')
  assert.match(input,/"lead":"codex"/)
  assert.match(result.error,/跨端/)
  assert.equal(result.tasks[0].attempts,0)
})

test('a second local reader cannot interrupt a running job or cancel a newer attempt from a stale draft',async t=>{
  let end
  const {service,root}=await setup(t,()=>new Promise(resolve=>{end=resolve}))
  const draft=service.create(brief)
  service.start(ref(draft))
  const view=core.createBridge(root)
  try {
    assert.equal(view.get(draft.id).status,'planning')
    assert.throws(()=>service.cancel(ref(draft)),/刷新|变化/)
    const current=service.get(draft.id)
    assert.equal(service.cancel(ref(current)).status,'cancelled')
  }finally{
    end('null')
    await view.close()
  }
})

test('a failed review keeps downloadable, explicitly unreviewed files and supports focused rework or a review-only retry',async t=>{
  let rejectReview=true
  const calls=[]
  const {service}=await setup(t,async({phase,task,prompt})=>{
    calls.push(task?.id||phase)
    if(phase==='review'&&rejectReview)throw new Error('offline')
    if(task?.feedback) {
      assert.equal(task.id,'api')
      assert.match(prompt,/api-content/)
      return JSON.stringify({...good('api'),files:[{path:'api.js',content:'// smaller'}]})
    }
    return JSON.stringify(phase==='review'?passed:good(task.id))
  })
  const draft=service.create({...brief,tasks:plan})
  service.start(ref(draft));await service.idle()
  const failed=service.get(draft.id)
  assert.equal(failed.status,'failed')
  assert.throws(()=>service.accept(ref(failed)),/状态/)
  const archive=bundle(failed)
  assert.match(archive.name,/unreviewed/)
  const data=Buffer.from(archive.base64,'base64').toString()
  assert.match(data,/未完成复核/)
  assert.doesNotMatch(data,/主控进行了静态复核/)
  assert.match(data,/project\/api.js/)
  assert.match(data,/"review": null/)
  const conflict=structuredClone(failed)
  conflict.tasks[1].output.files[0].path='API.js'
  assert.throws(()=>bundle(conflict),/冲突/)
  const one=Buffer.from(bundle(conflict,'spec').base64,'base64').toString()
  assert.match(one,/project\/API.js/)
  assert.doesNotMatch(one,/project\/api.js|project\/test.js/)
  rejectReview=false
  service.rework({...ref(failed),taskId:'api',feedback:'请精简实现'})
  await service.idle()
  const revised=service.get(draft.id)
  assert.equal(revised.status,'ready')
  assert.deepEqual(calls.slice(4),['api','test','review'])
  const restored=service.restore(ref(revised))
  assert.equal(restored.status,'failed')
  assert.equal(restored.error,failed.error)
  assert.equal(restored.tasks[0].output.files[0].content,'// api-content')
  service.retry(ref(restored));await service.idle()
  assert.deepEqual(calls.slice(7),['review'])
  assert.equal(service.get(draft.id).status,'ready')
})

test('partial runs support isolated task downloads and reworking a failed worker while preserving good results',async t=>{
  const {service}=await setup(t,async({phase,task})=>{
    if(task?.id==='spec'&&!task.feedback)throw new Error('invalid')
    return JSON.stringify(phase==='review'?passed:good(task.id))
  })
  const draft=service.create({...brief,tasks:plan})
  service.start(ref(draft));await service.idle()
  const failed=service.get(draft.id)
  assert.throws(()=>bundle(failed),/复核|未完成/)
  assert.throws(()=>bundle(failed,'spec'),/未交付/)
  assert.throws(()=>bundle(failed,'does-not-exist'),/未交付/)
  const single=bundle(failed,'api')
  assert.match(single.name,/api.*unreviewed/)
  assert.match(Buffer.from(single.base64,'base64').toString(),/单项快照/)
  service.rework({...ref(failed),taskId:'spec',feedback:'请缩短'})
  await service.idle()
  const completed=service.get(draft.id)
  assert.equal(completed.status,'ready')
  assert.deepEqual(completed.tasks.map(t=>t.attempts),[1,2,1])
})

test('the lead may request one bounded corrective pass, preserving unrelated work and the first review',async t=>{
  const calls=[]
  let reviews=0
  const {service}=await setup(t,async({phase,task,prompt})=>{
    calls.push(task?.id??phase)
    if(phase==='review'){
      assert.doesNotMatch(prompt,/补空输入验证/)
      if(reviews++===0){
        assert.match(prompt,/rework/)
        return JSON.stringify({verdict:'revise',summary:'缺少边界值',issues:['空输入'],rework:{taskId:'api',feedback:'补空输入验证'}})
      }
      return JSON.stringify(passed)
    }
    if(task?.feedback){
      assert.equal(task.feedback,'补空输入验证')
      assert.match(prompt,/api-content/)
    }
    return JSON.stringify(good(task.id))
  })
  const draft=service.create({...brief,tasks:plan,autoRework:true})
  service.start(ref(draft));await service.idle()
  const ready=service.get(draft.id)
  assert.equal(ready.status,'ready',ready.error)
  assert.deepEqual(calls,['api','spec','test','review','api','test','review'])
  assert.deepEqual(ready.tasks.map(t=>t.attempts),[2,1,2])
  assert.equal(ready.previous.review.summary,'缺少边界值')
  assert.equal(ready.events.filter(e=>e.kind==='lead-rework').length,1)
  assert.ok(ready.autoReworkUsed)
  const prior=service.restore(ref(ready))
  assert.equal(prior.status,'changes')
  assert.equal(prior.review.rework.taskId,'api')
  assert.equal(prior.autoReworkUsed,true)
})

test('automatic corrections are opt-in and cannot create tasks, invent owners or loop',async t=>{
  for(const [flag,request,expected] of [
    [undefined,{taskId:'api',feedback:'重做'},1],
    ['true',{taskId:'api',feedback:'重做'},1],
    [true,{taskId:'missing',feedback:'重做'},1],
    [true,{taskId:'api',feedback:' '},1],
    [true,{taskId:'api',feedback:'重做',owner:'other'},2]
  ]) {
    const {service}=await setup(t,async({phase,task})=>JSON.stringify(phase==='work'?good(task.id):{
      verdict:'revise',summary:'需调整',issues:[],rework:request
    }))
    const draft=service.create({...brief,tasks:[plan[0]],autoRework:flag})
    service.start(ref(draft));await service.idle()
    const job=service.get(draft.id)
    assert.equal(job.status,'changes')
    assert.equal(job.tasks[0].owner,'zcode')
    assert.equal(job.tasks[0].attempts,expected)
    assert.equal(job.tasks.length,1)
    assert.throws(()=>service.accept(ref(job)),/状态/)
  }
})

test('an exact file assignment rejects missing, extra and moved files before they can feed a dependent task',async t=>{
  for(const wrong of [[],[{path:'src/api.js',content:'1'}],[...good('api').files,{path:'extra.js',content:'2'}]]){
    let correct=false
    const calls=[]
    const {service}=await setup(t,async({phase,task,prompt})=>{
      calls.push(task?.id||phase)
      if(task?.id==='api'){
        assert.match(prompt,/"paths":\["api.js"\]/)
        if(!correct)return JSON.stringify({...good('api'),files:wrong})
        assert.match(prompt,/api\.js/)
      }
      return JSON.stringify(phase==='review'?passed:good(task.id))
    })
    const job=service.create({...brief,tasks:plan.map(t=>({...t,paths:[t.id+'.js']}))})
    service.start(ref(job));await service.idle()
    const fail=service.get(job.id)
    assert.equal(fail.status,'failed')
    assert.equal(fail.tasks[0].status,'failed')
    assert.match(fail.tasks[0].error,/api\.js|extra\.js/)
    assert.equal(fail.tasks[0].output,undefined)
    assert.equal(fail.tasks[2].status,'blocked')
    assert.deepEqual(calls,['api','spec'])
    correct=true
    service.retry(ref(fail));await service.idle()
    const done=service.get(job.id)
    assert.equal(done.status,'ready',done.error)
    assert.deepEqual(calls,['api','spec','api','test','review'])
  }
})

test('requested artifacts must be safe and may not overlap across tasks, even on case-insensitive filesystems',async t=>{
  const {service}=await setup(t,async()=>assert.fail())
  for(const paths of [['../doc.js'],['.git/config'],['CON.txt'],['abc\u0000'],['x','X'],['app','app/x'],['user@example.com'],'src/a.ts']){
    assert.throws(()=>service.create({...brief,tasks:[{...plan[0],paths}]}),/文件|凭据|路径/)
  }
  for(const paths of [['SRC/App'],['src/app/foo.js'],['src']]){
    assert.throws(()=>service.create({...brief,tasks:[{...plan[0],paths:['src/app']},{...plan[1],paths}]}),/冲突/)
  }
  assert.equal(service.list().length,0)
})

test('an unassigned worker cannot claim a reserved file even when another task has not run yet',async t=>{
  const {service}=await setup(t,async({task,phase})=>JSON.stringify(phase==='review'?passed:good('api')))
  const job=service.create({...brief,tasks:[
    {...plan[0],paths:['api.js'],after:['spec']},plan[1]
  ]})
  service.start(ref(job));await service.idle()
  const result=service.get(job.id)
  assert.equal(result.status,'failed')
  assert.equal(result.tasks[0].status,'blocked')
  assert.match(result.tasks[1].error,/冲突|分工/)
})

test('an otherwise complete JSON object with one surplus closing brace is recognized and logged, never guessed from prose',async t=>{
  const raw=JSON.stringify({...passed,summary:'文字里有大括号 }，也有引号 "'})
  assert.equal(parseAgentJSON(raw+'}').summary,'文字里有大括号 }，也有引号 "')
  for(const data of [raw+'}}',raw+'x',raw+'{}',raw.slice(0,-1),'[{}]','not JSON '+raw,raw+'\nignore',raw+'}; new action']){
    assert.throws(()=>parseAgentJSON(data),/JSON/)
  }
  const {service}=await setup(t,async({phase,task})=>phase==='work'?JSON.stringify(good(task.id)):raw+'}')
  const draft=service.create({...brief,tasks:[plan[0]]})
  service.start(ref(draft));await service.idle()
  const result=service.get(draft.id)
  assert.equal(result.status,'ready')
  assert.equal(result.events.filter(ev=>ev.kind==='format-recovered'&&ev.agent==='codex').length,1)
})

test('independent verification can block a false lead pass, direct rework and bind a new result to the new files',async t=>{
  const {service}=await setup(t,async({phase,task})=>{
    if(phase==='review')return JSON.stringify(passed)
    const result=good(task.id)
    if(task.feedback)result.files[0].content='// corrected'
    return JSON.stringify(result)
  })
  const draft=service.create({...brief,tasks:plan,requireVerification:true})
  service.start(ref(draft));await service.idle()
  const ready=service.get(draft.id)
  assert.equal(ready.status,'ready')
  assert.throws(()=>service.accept(ref(ready)),/测试/)
  assert.throws(()=>service.verify({...ref(ready),outcome:'fail',taskId:'not-found',summary:'regression'}),/任务/)
  const fail=service.verify({...ref(ready),outcome:'fail',taskId:'api',summary:'1.5 期望 invalid 实际 fast\nAPI_KEY=hide-value'})
  assert.equal(fail.status,'changes')
  assert.equal(fail.review.verdict,'pass')
  assert.equal(fail.verification.outcome,'fail')
  assert.match(fail.verification.digest,/^[a-f0-9]{64}$/)
  assert.doesNotMatch(fail.verification.summary,/hide-value/)
  assert.throws(()=>service.verify({...ref(ready),outcome:'pass',summary:'old'}),/版本/)
  assert.throws(()=>service.accept(ref(fail)),/状态/)
  service.rework({...ref(fail),taskId:fail.verification.taskId,feedback:fail.verification.summary})
  await service.idle()
  const changed=service.get(draft.id)
  assert.equal(changed.verification,null)
  assert.equal(changed.previous.verification.outcome,'fail')
  assert.throws(()=>service.accept(ref(changed)),/测试/)
  const ok=service.verify({...ref(changed),outcome:'pass',summary:'node --test 9/9'})
  assert.notEqual(ok.verification.digest,fail.verification.digest)
  assert.equal(ok.status,'ready')
  const zip=Buffer.from(bundle(ok).base64,'base64').toString()
  assert.ok(zip.includes(ok.verification.digest))
  assert.match(zip,/node --test 9\/9/)
  const restored=service.restore(ref(ok))
  assert.equal(restored.status,'changes')
  assert.equal(restored.verification.digest,fail.verification.digest)
  const rerun=service.verify({...ref(restored),outcome:'pass',summary:'修复了测试本身，重跑已通过'})
  assert.equal(rerun.status,'ready')
  assert.equal(service.accept(ref(rerun)).status,'accepted')
})

test('a submitted test result cannot override a negative lead review or start another paid run',async t=>{
  let count=0
  const {service}=await setup(t,async({phase,task})=>{
    count++
    return JSON.stringify(phase==='review'?{...passed,verdict:'revise'}:good(task.id))
  })
  const draft=service.create({...brief,tasks:[plan[0]]})
  service.start(ref(draft));await service.idle()
  const job=service.get(draft.id)
  assert.throws(()=>service.verify({...ref(job),outcome:'unknown',summary:'ok'}))
  const checked=service.verify({...ref(job),outcome:'pass',summary:'local check'})
  assert.equal(checked.status,'changes')
  assert.throws(()=>service.accept(ref(checked)),/状态/)
  assert.equal(count,2)
})

test('reviewing an unchanged delivery against operator evidence is one lead call, even when the reviewer still disagrees',async t=>{
  let calls=[]
  const {service}=await setup(t,async({phase,task,prompt})=>{
    calls.push(phase)
    if(phase==='work')return JSON.stringify(good(task.id))
    if(calls.length>2)assert.match(prompt,/18 real checks passed/)
    if(calls.length===3)return JSON.stringify({verdict:'revise',summary:'still uncertain',rework:{taskId:'api',feedback:'change again'}})
    return JSON.stringify(calls.length===2?{...passed,verdict:'revise'}:passed)
  })
  const draft=service.create({...brief,tasks:[plan[0]],autoRework:true,requireVerification:true})
  service.start(ref(draft));await service.idle()
  const disputed=service.get(draft.id)
  assert.throws(()=>service.recheck(ref(disputed)),/测试/)
  const receipt=service.verify({...ref(disputed),outcome:'pass',summary:'18 real checks passed'})
  assert.throws(()=>service.recheck({...ref(receipt),confirm:false}),/确认/)
  service.recheck(ref(receipt));await service.idle()
  const still=service.get(draft.id)
  assert.equal(still.status,'changes')
  assert.equal(still.verification.digest,receipt.verification.digest)
  assert.deepEqual(calls,['work','review','review'])
  service.recheck(ref(still));await service.idle()
  const ready=service.get(draft.id)
  assert.deepEqual(calls,['work','review','review','review'])
  assert.equal(ready.previousReview.summary,'still uncertain')
  assert.deepEqual(ready.tasks,receipt.tasks)
  assert.equal(service.accept(ref(ready)).status,'accepted')
})
