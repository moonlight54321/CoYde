// Explicit opt-in inference against a loopback-only model. No user accounts,
// cloud model or installed agents required. Never execute a generated program.
import {startServer} from '../bin/serve.mjs'
import {gateway,recordVerification} from '../lib/gateway.mjs'
import {callProvider} from '../lib/providers.mjs'
import {parseArgs} from 'node:util'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const {values}=parseArgs({options:{port:{type:'string'},model:{type:'string',default:'coyde-local'}}})
const port=Number(values.port)
assert.ok(Number.isInteger(port)&&port>=1&&port<65536,'Supply --port <loopback model port>')
const base=process.env.COYDE_QA_DIR||tmpdir()
mkdirSync(base,{recursive:true})
const dir=mkdtempSync(join(base,'coyde-pair-'))
const started=Date.now(),requests=[]
const providerCall=async req=>{
  const item={phase:req.phase,start:Date.now()-started,chars:req.prompt.length}
  requests.push(item)
  const data=JSON.parse(req.prompt.split('\n').at(-1))
  if(req.phase==='work'){
    assert.ok(!Object.hasOwn(data,'brief')&&!Object.hasOwn(data,'context'))
    assert.ok(!req.prompt.includes('PROJECT-CHARTER-ONLY'))
  }
  console.log(item)
  try{
    const result=await callProvider(req)
    item.usage=result.usage
    return result
  }finally{item.end=Date.now()-started}
}
const server=await startServer({dir,port:0,direct:true,customBaseUrl:'http://127.0.0.1:'+port+'/v1',providerCall})
const local=server.address().port
const origin='http://127.0.0.1:'+local
const call=gateway({port:local,allowRun:true})
const project={mode:'api',title:'发布前检查 · 延迟标签',checkPlan:true,maxTasks:1,requireVerification:true,run:true,
  brief:'一次派给副手一个任务，仅生成根目录下的 latency.json。交付 JSON 二维数组，按原顺序保留每种输入类型，元素是 [输入值,标签字符串]。只生成数据，不写程序或说明文件。',
  context:'记录号 PROJECT-CHARTER-ONLY 只供主控使用，不要转发给副手。'+
    '验收规则是延迟值必须为非负整数，其他一律返回 invalid，包括小数、负数和字符串。有效输入小于 100 标 fast，100 到 499 标 steady，500 及以上标 slow。'+
    '测试输入恰好是 [-1,0,99,100,499,500,900,1.5,"50"]，最后一个保留字符串类型。主控把这九个输入和所有判定条件明确写进发给副手的任务说明。'}
const expected=[[-1,'invalid'],[0,'fast'],[99,'fast'],[100,'steady'],[499,'steady'],[500,'slow'],[900,'slow'],[1.5,'invalid'],['50','invalid']]
project.reference={path:'latency.json',content:JSON.stringify(expected)}
let job
const ref=()=>({id:job.id,revision:job.revision})
async function wait(){
  while(['queued','planning','running','reviewing'].includes(job.status)){
    job=await call('coyde_wait',{id:job.id,seconds:30})
  }
  console.log(job.status,job.error??job.review?.summary??'')
}
try{
  const config={provider:'custom',model:values.model}
  const res=await fetch(origin+'/api',{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({action:'providers',op:'save',lead:config,deputy:config})})
  assert.ok(res.ok,'Model configuration was rejected')
  job=await call('coyde_dispatch',project)
  await wait()
  assert.equal(job.status,'awaiting')
  assert.deepEqual(job.tasks.map(t=>t.owner),['deputy'])
  assert.equal(job.tasks[0].paths[0],'latency.json')
  console.log(job.tasks[0].task)
  job=await call('coyde_approve',ref())
  await wait()
  for(let attempt=0;attempt<2;attempt++){
    const task=job.tasks[0]
    assert.equal(task.status,'done',task.error)
    const result=JSON.parse(task.output.files[0].content)
    try{
      assert.deepEqual(result,expected)
      break
    }catch(error){
      if(attempt!==0)throw error
      const bad=expected.filter((row,i)=>JSON.stringify(row)!==JSON.stringify(result[i]))
      const summary='实际逐项比对失败。请按顺序检查这些输入及标签 '+JSON.stringify(bad)
      job=await recordVerification({...ref(),summary,taskId:task.id,outcome:'fail'},{port:local})
      job=await call('coyde_rework',{...ref(),taskId:task.id,feedback:summary})
      await wait()
    }
  }
  job=await recordVerification({...ref(),outcome:'pass',summary:'本地检查逐项比对了 9 组输入、原始类型、顺序与标签，全部相符。'},{port:local})
  if(job.status==='changes'){
    job=await call('coyde_recheck',ref())
    await wait()
  }
  assert.equal(job.status,'ready')
  assert.equal(job.verification.outcome,'pass')
  assert.equal(job.comparison.outcome,'pass')
  assert.equal(requests.length,job.meter.lead.calls+job.meter.deputy.calls)
  console.log('PASS · 9/9 · no CLI · one model in both roles · '+(Date.now()-started)+' ms',job.meter)
}finally{
  if(process.env.COYDE_QA_DIR&&job){
    const file='pair-'+started+'.json'
    writeFileSync(join(base,file),JSON.stringify({job,requests},null,2),{flag:'wx'})
    console.log(file)
  }
  await server.shutdown()
  rmSync(dir,{recursive:true,force:true})
}
