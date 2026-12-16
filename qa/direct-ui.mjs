// Real browser, synthetic provider. Never needs a cloud API key.
import {startServer} from '../bin/serve.mjs'
import {gateway} from '../lib/gateway.mjs'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const {chromium}=await import(process.env.COYDE_PLAYWRIGHT?pathToFileURL(process.env.COYDE_PLAYWRIGHT):'playwright-core')
const out=process.env.COYDE_SCREENSHOTS
if(out)mkdirSync(out,{recursive:true})
const dir=mkdtempSync(join(out||tmpdir(),'coyde-direct-'))
const calls=[]
const key1='test-user-token-1',key2='test-user-token-2'
const providerCall=async req=>{
  const {phase,apiKey}=req
  calls.push([phase,apiKey])
  const task={id:'main',owner:'deputy',title:'修正延迟分级',task:'只接受整数',criterion:'拒绝 1.5',paths:['latency.mjs'],after:[]}
  const output={summary:'已补上整数判断',files:[{path:'latency.mjs',content:'export const valid = Number.isSafeInteger\n'}],checks:[],risks:[]}
  const review={verdict:'pass',summary:'静态复核通过',issues:[],rework:null}
  return {text:JSON.stringify(phase==='plan'?{tasks:[task]}:phase==='work'?output:review),usage:{input:158,output:20}}
}
const server=await startServer({dir,port:0,direct:true,providerCall})
let browser
try{
  browser=await chromium.launch({channel:process.env.COYDE_BROWSER||'chrome'})
  const p=await browser.newPage({viewport:{width:1440,height:900}})
  p.setDefaultTimeout(6000)
  const errors=[]
  p.on('pageerror',e=>errors.push(String(e)))
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])})
  const click=action=>p.locator('[data-do="'+action+'"]:visible').first().click()
  const state=status=>p.waitForSelector('.summary[data-status="'+status+'"]')
  const shot=async name=>{if(out)await p.screenshot({path:join(out,'api-'+name+'.png'),animations:'disabled'})}
  const leak=()=>p.evaluate(key=>[JSON.stringify(localStorage),JSON.stringify(sessionStorage),document.body.innerHTML].some(s=>s.includes(key)),key1)
  const origin='http://127.0.0.1:'+server.address().port
  await p.goto(origin)
  await state('preview')
  await shot('home')
  await click('keys')
  await p.selectOption('#keyProvider','deepseek')
  assert.equal(await p.locator('#keySecret').getAttribute('type'),'password')
  assert.equal(await p.locator('#keySecret').getAttribute('autocomplete'),'off')
  await shot('connect')
  await p.fill('#keySecret',key1)
  await click('saveKeys')
  await p.waitForSelector('#title')
  assert.equal(await p.inputValue('#method'),'api')
  assert.equal(await leak(),false)
  assert.deepEqual(calls,[])
  await p.fill('#title','延迟分级 · 修复小数边界')
  await p.fill('#brief','只接收非负整数，补上边界测试')
  await p.selectOption('#maxTasks','1')
  await shot('project')
  await click('saveDraft')
  await state('draft')
  await p.reload()
  await state('draft')
  assert.deepEqual(calls,[])
  await click('start')
  await click('confirmStart')
  await state('awaiting')
  await click('plan')
  assert.equal(await p.inputValue('.task-agent'),'deputy')
  await click('approvePlan')
  await state('ready')
  assert.deepEqual(calls,[['plan',key1],['work',key1],['review',key1]])
  assert.equal(await leak(),false)
  await click('spec')
  assert.match(await p.innerText('#dialog'),/316/)
  await click('close')
  await click('connections')
  await click('keys')
  await p.fill('#keySecret',key1)
  await p.check('#separateProvider')
  await p.selectOption('#peerProvider','glm')
  assert.equal(await p.inputValue('#peerSecret'),'')
  await p.fill('#peerSecret',key2)
  await click('saveKeys')
  await p.waitForSelector('#title')
  await p.fill('#title','跨服务')
  await p.fill('#brief','演示跨服务设置')
  await p.uncheck('#checkPlan')
  await click('saveDraft')
  await state('draft')
  await click('start')
  await click('confirmStart')
  await state('ready')
  assert.deepEqual(calls.slice(3),[['plan',key1],['work',key2],['review',key1]])
  await click('connections')
  await click('clearKeys')
  await p.waitForSelector('#keySecret')
  assert.equal(await leak(),false)
  await click('close')
  await click('new')
  await p.fill('#title','本机新工程')
  await p.fill('#brief','直接在草稿填写 Key')
  await p.fill('#keySecret',key1)
  await p.selectOption('#keyProvider','glm')
  assert.equal(await p.inputValue('#keySecret'),'')
  await p.fill('#keySecret',key2)
  await p.locator('#compareOptions summary').click()
  await p.setInputFiles('#checkFile',{name:'reference.json',mimeType:'application/json',buffer:Buffer.from('{"privatelyHeld":123}')})
  assert.equal(await p.inputValue('#checkPath'),'reference.json')
  await click('saveDraft')
  await state('draft')
  assert.equal(calls.length,6)
  await click('spec')
  assert.match(await p.innerText('#dialog'),/reference\.json/)
  assert.doesNotMatch(await p.innerText('#dialog'),/privatelyHeld/)
  await click('close')
  const supervisor=gateway({port:server.address().port,allowRun:true,as:'codex'})
  const delegated=await supervisor('coyde_delegate',{mode:'api',title:'只给副手的活',task:'写函数',criterion:'整数',paths:['latency.mjs']})
  const ready=await supervisor('coyde_wait',{id:delegated.id,seconds:1})
  assert.equal(ready.status,'decision')
  await p.reload()
  await p.locator('.job[data-id="'+ready.id+'"]').click()
  await state('decision')
  assert.match(await p.innerText('#project'),/Codex/)
  assert.equal(calls.length,7)
  await click('localReview')
  await click('confirmLocalReview')
  await state('ready')
  assert.equal(calls.length,8)
  assert.equal(calls.at(-1)[0],'review')
  for(const width of [320,390,740,1280]){
    await p.setViewportSize({width,height:780})
    if(width<961&&!(await p.isVisible('[data-do="connections"]')))await click('sidebar')
    await click('connections')
    await click('keys')
    await p.check('#separateProvider')
    if(width===390)await shot('mobile')
    assert.ok(await p.evaluate(()=>document.querySelector('#dialog').scrollWidth<=document.querySelector('#dialog').clientWidth+1))
    await click('close')
  }
  assert.deepEqual(errors,[])
  console.log('PASS · API-only onboarding, reload, narrow scope, multi-provider switch, reset and four widths')
}finally{
  await browser?.close()
  await server.shutdown()
  rmSync(dir,{recursive:true,force:true})
}
