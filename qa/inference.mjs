// Explicit opt-in live inference test. Requires a loopback-only model server
// supporting /v1/responses and /v1/chat/completions with alias "coyde-local".
// No external provider or normal profile is used. Never execute model output.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {createNativeRunner,discoverAgents,gateway} from '../lib/index.mjs'
import {startServer} from '../bin/serve.mjs'
import {startFixture} from './native-fixture.mjs'
import {recordVerification} from '../lib/gateway.mjs'

const {values}=parseArgs({options:{
  port:{type:'string'},lead:{type:'string',default:'codex'},manual:{type:'boolean'},pair:{type:'boolean'},
  correct:{type:'string'},feedback:{type:'string'},recheck:{type:'string'},evidence:{type:'string'},auto:{type:'boolean'}
}})
const inferencePort=Number(values.port)
assert.ok(Number.isInteger(inferencePort)&&inferencePort>0&&inferencePort<=65535,'Use --port <local port>')
const lead=values.lead
assert.ok(['codex','zcode'].includes(lead))
const worker=lead==='codex'?'zcode':'codex'
const paths=discoverAgents()
assert.ok(paths.codex&&paths.zcode,'Both CLIs are required')
const base=process.env.COYDE_QA_DIR||tmpdir()
mkdirSync(base,{recursive:true})
let baseline
const replayFile=values.correct??values.recheck
if(replayFile){
  assert.ok(new RegExp('^inference-'+lead+'-[0-9]+\\.json$').test(replayFile))
  baseline=JSON.parse(readFileSync(join(base,replayFile),'utf8')).job
  assert.equal(baseline.lead,lead)
  if(values.recheck)assert.ok(!values.correct&&baseline.status===(values.evidence?'changes':'failed')&&baseline.tasks.every(t=>t.status==='done'))
  else assert.ok(values.feedback&&['changes','ready'].includes(baseline.status))
}
const root=mkdtempSync(join(base,'coyde-local-model-'))
const tasks=[
  {id:'impl',title:'延迟分级函数',owner:worker,task:'只交付 latency.mjs，在 JavaScript 中具名导出函数 latency(ms)。',criterion:'处理全部边界值和无效输入',after:[],paths:['latency.mjs']},
  {id:'cases',title:'边界用例',owner:lead,task:'只交付 cases.json，内容为 [输入值,期望值] 组成的二维 JSON 数组。',criterion:'包含题目列出的 9 个输入，包括数字字符串',after:[],paths:['cases.json']}
]
const project={
  title:'请求延迟分级',
  brief:'为开发者工具实现请求延迟分级，交付两个独立文件。只拆为两个无依赖的并行任务。'+
    worker+' 交付 latency.mjs，具名导出纯函数 latency(ms)。'+
    lead+' 交付 cases.json，文件是由 [输入值,期望值] 组成的二维 JSON 数组。两者无需互相导入。'+
    '不要增加其他任务，文件都在根目录。由主控检查两个文件是否符合规则。',
  context:'接口 latency(ms) 只接受非负整数。先检查类型且必须是整数，再检查范围。正小数（如 1.5）、负数、非数字一律返回字符串 invalid。'+
    '有效输入小于 100 返回 fast，从 100 起且小于 500 返回 steady，从 500 起返回 slow。'+
    '用例恰好包含这九个输入（任意顺序，必须保留类型） [-1, 0, 99, 100, 499, 500, 900, 1.5, "50"]（只有最后一个是字符串）。'+
    'JavaScript 使用 ES 模块，不引入依赖。JSON 每个用例单独一行，第一项是 [-1,"invalid"]，最后两项是 [1.5,"invalid"] 和 ["50","invalid"]。每项只能有两个元素。',
  lead,workers:[worker,lead],checkPlan:true,run:true,autoRework:!!values.auto,...(values.manual?{tasks}:{})
}
const expected=[[-1,'invalid'],[0,'fast'],[99,'fast'],[100,'steady'],[499,'steady'],
  [500,'slow'],[900,'slow'],[1.5,'invalid'],['50','invalid']]
if(values.pair){
  project.brief='仅拆成两项，全部由副手 '+worker+' 依次执行。第一项只交付 latency.mjs，具名导出纯函数 latency(ms)。第二项只交付 cases.json，文件是由 [输入值,期望值] 组成的二维 JSON 数组。两个文件均放在根目录。任务之间没有依赖。每项说明都须明确重述判定规则，第二项必须写出九个输入。'
  project.workers=[worker]
  project.strategy='pair'
  project.maxTasks=2
  project.reference={path:'cases.json',content:JSON.stringify(expected)}
  project.context+=' 用例顺序严格固定，不得调整。'
  for(const task of tasks){
    task.owner=worker
    task.task+=' '+project.context
  }
}
let endpoints,server,job
const started=Date.now()
const timeline=[]
const progress=(msg)=>console.log(((Date.now()-started)/1000).toFixed(1)+' s · '+msg)
try {
  endpoints=await startFixture(null,{root,zcodePath:paths.zcode,inferencePort})
  const native=createNativeRunner(root,{paths,timeoutMs:200_000,environments:{
    codex:endpoints.codex.env,zcode:endpoints.zcode.env
  }})
  let replay=!!baseline
  const runner={info:native.info,run:async request=>{
    const {phase,agent,task}=request
    if(values.pair&&phase==='work'){
      assert.equal(agent,worker)
      assert.ok(!Object.hasOwn(JSON.parse(request.prompt.split('\n').at(-1)),'context'))
    }
    if(replay){
      if(phase==='review')return JSON.stringify(baseline.review)
      return JSON.stringify(baseline.tasks.find(t=>t.id===task.id).output)
    }
    const record={agent,phase,taskId:task?.id,started:Date.now()-started}
    timeline.push(record)
    progress(agent+' · '+phase+' '+(task?.id??''))
    try{
      const answer=await native.run(request)
      record.answer=answer
      return answer
    }catch(e) {record.error=e.message;throw e}
    finally{record.finished=Date.now()-started}
  }}
  server=await startServer({dir:join(root,'project'),port:0,runner})
  const call=gateway({port:server.address().port,allowRun:true})
  job=await call('coyde_dispatch',baseline?{...project,tasks:baseline.tasks}:project)
  const wait=async()=>{
    while(['queued','planning','running','reviewing'].includes(job.status)){
      job=await call('coyde_wait',{id:job.id,seconds:25})
    }
    progress(job.status+' · '+(job.error||job.review?.summary||''))
  }
  await wait()
  if(values.recheck){
    assert.deepEqual(job.tasks.map(t=>t.output),baseline.tasks.map(t=>t.output))
    replay=false
    progress('Replayed the completed artifacts. Retrying review only.')
    if(values.evidence){
      job=await recordVerification({id:job.id,revision:job.revision,outcome:'pass',summary:values.evidence},{port:server.address().port})
    }
    job=await call(values.evidence?'coyde_recheck':'coyde_retry',{id:job.id,revision:job.revision})
    await wait()
    assert.deepEqual(job.tasks.map(t=>t.output),baseline.tasks.map(t=>t.output))
  }else if(baseline){
    assert.deepEqual(job.tasks.map(t=>t.output),baseline.tasks.map(t=>t.output))
    const target=job.tasks.find(t=>t.output.files.some(f=>f.path==='latency.mjs'))
    replay=false
    progress('Replayed recorded deliveries. Requesting correction on '+target.id)
    job=await call('coyde_rework',{id:job.id,revision:job.revision,taskId:target.id,feedback:values.feedback})
    await wait()
    const original=baseline.tasks.find(t=>t.id!==target.id)
    assert.deepEqual(job.tasks.find(t=>t.id===original.id).output,original.output)
  }
  if(!values.manual&&job.status==='awaiting'){
    assert.equal(job.tasks.length,2,'Planner changed task count')
    for(const t of tasks){
      const planned=job.tasks.find(x=>x.paths.includes(t.paths[0]))
      assert.equal(planned?.owner,t.owner,'Planner changed ownership')
      assert.deepEqual(planned.paths,t.paths,'Planner changed deliverables')
      assert.match(planned.task+' '+planned.title,t.id==='impl'?/latency|延迟分级函数/:/cases|用例/i)
      assert.deepEqual(planned.after,[],'Tasks should run in parallel')
    }
    job=await call('coyde_approve',{id:job.id,revision:job.revision})
    await wait()
  }
  assert.equal(job.status,'ready','Expected both outputs to reach lead review')
  if(values.pair)assert.equal(job.comparison.outcome,'pass')
  const files=job.tasks.flatMap(t=>t.output.files)
  assert.deepEqual(files.map(f=>f.path).sort(),['cases.json','latency.mjs'])
  const cases=JSON.parse(files.find(f=>f.path==='cases.json').content)
  assert.equal(cases.length,expected.length)
  for(const [input,want] of expected)assert.deepEqual(cases.find(row=>row[0]===input),[input,want])
  const code=files.find(f=>f.path==='latency.mjs').content
  const check=spawnSync(process.execPath,['--input-type=module','--check'],{input:code,cwd:root,windowsHide:true})
  assert.equal(check.status,0,'Invalid ES module')
  assert.match(code,/\bexport\s+(?:function|const)\s+latency\b/)
  const runs=timeline.filter(e=>e.phase==='work')
  if(values.recheck){
    assert.equal(runs.length,0)
    assert.equal(timeline.length,1)
    assert.equal(timeline[0].phase,'review')
    progress('PASS · review-only retry · 9 unchanged cases · JS syntax only')
  }else if(baseline){
    assert.equal(runs.length,1)
    assert.equal(runs[0].agent,worker)
    assert.equal(timeline.length,2)
    progress('PASS · targeted rework only · static review · 9 unchanged cases · JS syntax only')
  }else{
    const initial=runs.slice(0,2)
    assert.equal(runs.length,job.autoReworkUsed?3:2)
    if(values.pair){
      assert.ok(initial[0].finished<=initial[1].started)
      progress('PASS · one lead and one serial deputy · static review · 9 checked cases · JS syntax only')
    }else{
      assert.ok(Math.max(...initial.map(r=>r.started))<Math.min(...initial.map(r=>r.finished)),'Workers did not overlap')
      progress('PASS · two CLI workers in parallel · static review · 9 checked data cases · JS syntax only')
    }
  }
}finally{
  await server?.shutdown()
  const requests=endpoints?.calls.map(({kind,status,omittedTools})=>({kind,status,omittedTools}))
  if(process.env.COYDE_QA_DIR){
    const name='inference-'+lead+'-'+started+'.json'
    writeFileSync(join(base,name),JSON.stringify({baseline:replayFile,job,timeline,requests},null,2),{flag:'wx'})
    progress('QA report · '+name)
  }
  await endpoints?.stop()
  rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:150})
}
