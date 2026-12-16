// A real Chrome session, a synthetic deputy and no cloud account.
import {startServer} from '../bin/serve.mjs'
import {mkdtempSync,mkdirSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const {chromium}=await import(process.env.COYDE_PLAYWRIGHT?pathToFileURL(process.env.COYDE_PLAYWRIGHT):'playwright-core')
const out=process.env.COYDE_SCREENSHOTS
if(out)mkdirSync(out,{recursive:true})
const dir=mkdtempSync(join(out||tmpdir(),'coyde-compare-'))
const calls=[],requests=[],errors=[]
const reference='[[-1,"invalid"],[0,"fast"],[99,"fast"],[100,"steady"],[499,"steady"],[500,"slow"],[900,"slow"],[1.5,"invalid"],["50","invalid"]]'
const mistake='[[0,"fast"],[1,"fast"],[99,"fast"],[100,"steady"],[499,"steady"],[500,"slow"],[900,"slow"],[-1,"invalid"],[1.5,"invalid"],["50","invalid"]]'
const hidden='private-answer-marker'
const html='<img id="should-not-render" src=x>'
const outputs=[mistake,reference,JSON.stringify({'<b>':html}),'[]+']
const providerCall=async req=>{
  const {phase}=req
  assert.ok(!JSON.stringify(req).includes(hidden))
  calls.push(phase)
  const task={id:'data',owner:'deputy',title:'分级用例',task:'按顺序交付',criterion:'核对类型',paths:['cases.json'],after:[]}
  const review={verdict:'pass',summary:'静态复核通过',issues:[],rework:null}
  const output=phase==='work'?{summary:'数据已交付',files:[{path:'cases.json',content:outputs.shift()}],checks:[],risks:[]}:null
  return {text:JSON.stringify(phase==='plan'?{tasks:[task]}:output||review)}
}
const server=await startServer({dir,port:0,direct:true,providerCall})
let browser
try{
  browser=await chromium.launch({channel:process.env.COYDE_BROWSER||'chrome'})
  const p=await browser.newPage({viewport:{width:1440,height:900}})
  p.setDefaultTimeout(6500)
  p.on('pageerror',e=>errors.push(String(e)))
  p.on('request',r=>{if(r.postData())requests.push(r.postData())})
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])})
  const click=action=>p.locator('[data-do="'+action+'"]:visible').first().click()
  const state=status=>p.waitForSelector('.summary[data-status="'+status+'"]')
  const pick=(id,text)=>p.setInputFiles(id,{name:'cases.json',mimeType:'application/json',buffer:Buffer.from(text)})
  const shot=async name=>{if(out)await p.screenshot({path:join(out,'comparison-'+name+'.png'),animations:'disabled'})}
  const start=async baseline=>{
    await p.fill('#title','九行数据，逐项核对')
    await p.fill('#brief','按输入顺序给出分级用例，保留类型')
    await p.uncheck('#checkPlan')
    await p.locator('#compareOptions summary').click()
    await pick('#checkFile',baseline)
    await click('saveDraft')
    await state('draft')
    const sent=requests.map(s=>JSON.parse(s)).filter(r=>r.op==='create').at(-1).reference
    assert.deepEqual(Object.keys(sent).sort(),['digest','path'])
    assert.match(sent.digest,/^[a-f0-9]{64}$/)
    await click('start')
    await click('confirmStart')
    await state('changes')
    await click('showDiff')
  }
  await p.goto('http://127.0.0.1:'+server.address().port)
  await state('preview')
  await click('keys')
  await p.selectOption('#keyProvider','deepseek')
  await p.fill('#keySecret','local-test-fake')
  await click('saveKeys')
  await start(reference)
  const rows=p.locator('#diffResult .diff-row')
  await rows.first().waitFor()
  assert.match(await rows.first().innerText(),/9[\s\S]+10/)
  assert.match(await rows.nth(1).innerText(),/\$\[0\]\[0\]/)
  assert.ok(await rows.count()<=12)
  await shot('desktop')
  for(const width of [320,390,740,1440]){
    await p.setViewportSize({width,height:860})
    if(width===390)await shot('mobile')
    assert.ok(await p.evaluate(()=>['#dialog','#diffResult','.diff-row'].every(s=>{
      const el=document.querySelector(s)
      return el.scrollWidth<=el.clientWidth+1
    })))
  }
  await click('draftFeedback')
  const draft=await p.inputValue('#feedback')
  assert.match(draft,/9.*10.*\$\[0\]\[0\]/)
  assert.doesNotMatch(draft,/invalid|1\.5|fast|slow/)
  assert.deepEqual(calls,['plan','work','review'])
  await click('close')
  await click('language')
  await click('theme')
  await p.reload()
  await state('changes')
  await click('showDiff')
  assert.equal(await rows.count(),0)
  await pick('#diffFile','[]')
  await p.getByText(/does not match/i).first().waitFor()
  assert.equal(await p.locator('[data-do="draftFeedback"]').count(),0)
  await pick('#diffFile',' '+reference)
  await rows.first().waitFor()
  await shot('dark')
  await pick('#diffFile','{}')
  await p.getByText(/does not match/i).first().waitFor()
  assert.equal(await rows.count(),0)
  assert.equal(await p.locator('[data-do="draftFeedback"]').count(),0)
  await pick('#diffFile',reference)
  await click('draftFeedback')
  assert.match(await p.inputValue('#feedback'),/Expected 9 items, received 10/)
  assert.deepEqual(calls,['plan','work','review'])
  await click('confirmRework')
  await state('ready')
  assert.deepEqual(calls,['plan','work','review','work','review'])
  assert.equal(await p.locator('[data-do="showDiff"]').count(),0)
  await click('restore')
  await click('confirmRestore')
  await state('changes')
  await click('showDiff')
  await click('previewReorder')
  assert.deepEqual(JSON.parse(await p.innerText('#reorderedContent')),JSON.parse(reference))
  assert.equal(calls.length,5)
  await shot('reuse')
  await click('close')
  await state('changes')
  assert.equal(calls.length,5)
  await click('showDiff')
  await click('previewReorder')
  await click('confirmReorder')
  await state('ready')
  assert.deepEqual(calls,['plan','work','review','work','review','review'])
  const sent=requests.map(s=>JSON.parse(s)).filter(r=>r.op==='reorder').at(-1)
  assert.deepEqual(sent.order,[7,0,2,3,4,5,6,8,9])
  assert.deepEqual(Object.keys(sent).sort(),['action','confirm','id','op','order','revision'])
  await click('accept')
  await state('accepted')
  await click('new')
  await start(JSON.stringify({'<b>':hidden}))
  await rows.first().waitFor()
  assert.match(await rows.first().innerText(),/private-answer-marker/)
  assert.equal(await p.locator('[data-do="previewReorder"]').count(),0)
  assert.equal(await p.locator('#diffResult img,#diffResult b').count(),0)
  await click('draftFeedback')
  assert.doesNotMatch(await p.inputValue('#feedback'),/private-answer-marker|should-not-render|<b>/)
  await click('close')
  assert.ok(!requests.some(r=>r.includes(hidden)))
  assert.ok(!readFileSync(join(dir,'bridge.sqlite')).includes(hidden))
  assert.ok(!await p.evaluate(marker=>JSON.stringify([localStorage,sessionStorage]).includes(marker),hidden))
  await click('new')
  await start('[1]')
  assert.match(await p.innerText('#dialog'),/invalid JSON/i)
  assert.equal(await rows.count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS · private comparison, wrong file, 9/10, draft, reordering, approval, 4 widths, EN dark, malformed output')
}finally{
  await browser?.close()
  await server.shutdown()
  rmSync(dir,{recursive:true,force:true})
}
