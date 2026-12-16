import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {startServer} from '../bin/serve.mjs'
import {gateway} from '../lib/gateway.mjs'

const key1='test-private-v1-a113',key2='test-private-v2-b114'
const primary={provider:'deepseek',apiKey:key1}
const config={lead:primary}
const project={mode:'api',title:'API Core',brief:'Test small module',context:'restricted-material',checkPlan:false}
const ref=({id,revision})=>({id,revision,confirm:true})
const plan={tasks:[{id:'src',title:'src',owner:'deputy',task:'add one',criterion:'one',after:[],paths:['example.txt']}]}
const reply=phase=>({text:JSON.stringify(phase==='plan'?plan:phase==='work'?{summary:'complete',files:[{path:'example.txt',content:'one'}],checks:[],risks:[]}:
  {verdict:'pass',summary:'reviewed',rework:null,issues:[]}),usage:{input:100,output:10,cached:5}})

async function setup(t,extra={}){
  const dir=mkdtempSync(join(tmpdir(),'coyde-direct-'))
  const calls=[]
  const server=await startServer({dir,port:0,direct:true,providerCall:async req=>{calls.push(req);return reply(req.phase)},...extra})
  const port=server.address().port
  const origin='http://127.0.0.1:'+port
  t.after(async()=>{await server.shutdown();rmSync(dir,{recursive:true,force:true})})
  const post=async(action,op,fields={},status=200)=>{
    const res=await fetch(origin+'/api',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action,op,...fields})})
    const data=await res.json()
    assert.doesNotMatch(JSON.stringify(data),new RegExp(key1+'|'+key2))
    assert.equal(res.status,status,data.error||op)
    return data
  }
  const providers=(...args)=>post('providers',...args)
  const bridge=(...args)=>post('bridge',...args)
  const wait=job=>gateway({port})('coyde_wait',{id:job.id,seconds:2})
  return {providers,bridge,post,wait,dir,calls,port}
}

test('one key drives two distinct models, refuses implicit spending, persists only routes and usage',async t=>{
  const {providers,bridge,calls,wait,dir}=await setup(t)
  const catalog=await providers('status')
  assert.ok(catalog.presets.deepseek)
  assert.equal(catalog.routes,null)
  const {routes}=await providers('save',config)
  assert.equal(routes.lead.provider,'deepseek')
  assert.notEqual(routes.lead.model,routes.deputy.model)
  assert.equal(calls.length,0)
  const draft=await bridge('create',{...project,requireVerification:true})
  assert.equal(draft.lead,'lead')
  assert.deepEqual(draft.workers,['deputy'])
  assert.equal(draft.strategy,'pair')
  assert.deepEqual(draft.routes,routes)
  await bridge('start',{...ref(draft),confirm:false},400)
  assert.equal(calls.length,0)
  await bridge('start',ref(draft))
  const result=await wait(draft)
  assert.equal(result.status,'ready')
  assert.deepEqual(calls.map(c=>c.phase),['plan','work','review'])
  assert.deepEqual(calls.map(c=>c.model),[routes.lead.model,routes.deputy.model,routes.lead.model])
  assert.ok(calls.every(c=>c.apiKey===key1))
  assert.doesNotMatch(calls[1].prompt,/restricted-material/)
  assert.equal(result.meter.lead.input,200)
  assert.equal(result.meter.deputy.reported,1)
  assert.equal(result.meter.deputy.output,10)
  await bridge('accept',ref(result),400)
  const verified=await bridge('verify',{...ref(result),outcome:'pass',summary:'verified'})
  assert.equal((await bridge('accept',ref(verified))).status,'accepted')
  assert.equal((await providers('clear')).routes,null)
  for(const file of readdirSync(dir,{withFileTypes:true,recursive:true}).filter(d=>d.isFile())){
    const bytes=readFileSync(join(file.parentPath,file.name))
    assert.ok(!bytes.includes(key1))
  }
})

test('mixed providers never swap credentials, and stale jobs cannot be redirected to a replacement model',async t=>{
  const {providers,bridge,wait,calls}=await setup(t)
  const mixed={lead:{...primary,model:'strong-one'},deputy:{provider:'glm',model:'worker-1',apiKey:key2}}
  await providers('save',mixed)
  const draft=await bridge('create',project)
  await providers('clear')
  await bridge('start',ref(draft),400)
  await providers('save',config)
  await bridge('start',ref(draft),400)
  assert.equal(calls.length,0)
  await providers('save',mixed)
  await bridge('start',ref(draft))
  assert.equal((await wait(draft)).status,'ready')
  assert.deepEqual(calls.map(c=>c.apiKey),[key1,key2,key1])
  assert.deepEqual(calls.map(c=>c.model),['strong-one','worker-1','strong-one'])
})

test('offline, missing keys, bad models, leaked credentials and untrusted endpoints fail before inference',async t=>{
  const offline=await setup(t,{direct:false})
  await offline.providers('save',config,400)
  const {providers,bridge,post,calls}=await setup(t)
  await bridge('create',project,400)
  for(const lead of [{provider:'custom',model:'fake',baseUrl:'http://127.0.0.1'},{...primary,provider:'constructor'},
    {...primary,model:'bad\nmodel'},{...primary,model:key1},{...primary,apiKey:''}])await providers('save',{lead},400)
  await providers('save',{lead:primary,deputy:{provider:'glm'}},400)
  await providers('save',{lead:primary,deputy:{provider:'zai',apiKey:key2}})
  await bridge('create',{...project,brief:'contains '+key2},400)
  await post('new','',{title:'copy '+key1},400)
  await bridge('create',{...project,workers:['codex']},400)
  assert.equal(calls.length,0)
})

test('runtime key changes are locked during execution and callback errors cannot leak configured data',async t=>{
  let finish
  const {providers,bridge,wait}=await setup(t,{providerCall:()=>new Promise(resolve=>{finish=resolve})})
  await providers('save',{lead:primary,deputy:{provider:'glm',apiKey:key2}})
  const job=await bridge('create',project)
  await bridge('start',ref(job))
  await providers('save',config,400)
  await providers('clear',{},400)
  finish({text:JSON.stringify({...plan,tasks:[{...plan.tasks[0],task:key2}]})})
  const result=await wait(job)
  assert.equal(result.status,'failed')
  assert.doesNotMatch(JSON.stringify(result),new RegExp(key2))
  assert.equal((await providers('clear')).routes,null)
})

test('the API-only route may be used via MCP when configured, never to set credentials',async t=>{
  const {providers,port,calls}=await setup(t)
  await providers('save',config)
  const call=gateway({port,allowRun:true})
  await assert.rejects(call('coyde_providers',config),/未知工具/)
  const job=await call('coyde_dispatch',{...project,run:true})
  const result=await call('coyde_wait',{id:job.id,seconds:2})
  assert.equal(result.status,'ready')
  assert.equal(calls.length,3)
})

test('a custom endpoint is selected by the server alone and local inference can omit a key',async t=>{
  const customBaseUrl='http://127.0.0.1:8872/v1'
  const {providers,bridge,wait,calls}=await setup(t,{customBaseUrl})
  const {presets}=await providers('status')
  assert.equal(presets.custom.optionalKey,true)
  const route={provider:'custom',model:'local-4b',baseUrl:'https://invalid.example'}
  await providers('save',{lead:route,deputy:route})
  const draft=await bridge('create',project)
  await bridge('start',ref(draft))
  assert.equal((await wait(draft)).status,'ready')
  assert.ok(calls.every(c=>c.baseUrl===customBaseUrl))
  assert.doesNotMatch(JSON.stringify(draft),/127\.0\.0\.1|invalid\.example/)
})
