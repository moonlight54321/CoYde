// Capture the public gallery using the built-in walkthrough, in a new temporary
// workspace. Does not load any installed agent, profile or account.
import {startServer} from '../bin/serve.mjs'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const {chromium}=await import(process.env.COYDE_PLAYWRIGHT?pathToFileURL(process.env.COYDE_PLAYWRIGHT):'playwright-core')
const output=process.env.COYDE_SCREENSHOTS
assert.ok(output,'Set COYDE_SCREENSHOTS to an output directory')
const out=join(output,'gallery')
mkdirSync(out,{recursive:true})
const dir=mkdtempSync(join(output,'coyde-capture-'))
const server=await startServer({dir,port:0,direct:true,providerCall:async()=>{throw new Error('unexpected provider request')}})
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
  browser=await chromium.launch({channel:process.env.COYDE_BROWSER||'chrome',headless:true})
  const p=await browser.newPage({viewport:{width:1440,height:925},deviceScaleFactor:1})
  const errors=[]
  p.setDefaultTimeout(6000)
  p.on('request',r=>{if(!r.url().startsWith(origin+'/'))errors.push(r.url())})
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])})
  const click=name=>p.locator('[data-do="'+name+'"]:visible').first().click()
  const pal=name=>p.locator('dialog[open] [data-pal="'+name+'"]:visible').first().click()
  const shot=async(name,fullPage=false)=>{
    await p.evaluate(async()=>{
      await document.fonts.ready
      await Promise.all([...document.images].map(img=>img.decode()))
      if([...document.querySelectorAll('body,main,.workspace,dialog[open]')].some(x=>x.scrollWidth>x.clientWidth+1))throw new Error('Page overflows')
      if([...document.querySelectorAll('input[type=password]')].some(i=>i.value))throw new Error('Unexpected credentials')
    })
    await p.mouse.move(10,10)
    await p.screenshot({path:join(out,name+'.png'),animations:'disabled',fullPage})
  }
  await p.goto(origin+'/#partners')
  await p.locator('dialog[open] [data-pal="adopt"]').waitFor()
  await shot('companions')
  await pal('adopt')
  await pal('dismiss')
  await p.locator('.cyp-dock').waitFor()
  await shot('welcome')
  await click('keys')
  await p.selectOption('#keyProvider','deepseek')
  await p.locator('#keySecret').blur()
  await shot('api')
  await click('close')
  await click('runDemo')
  await p.waitForSelector('[data-status="running"]')
  await shot('running')
  await p.waitForSelector('[data-status="ready"]')
  await shot('board')
  await click('files')
  await shot('files')
  await click('theme')
  await click('language')
  await click('tasks')
  await shot('english')
  await click('language')
  await p.locator('[data-pets]').click()
  await pal('choose-fish')
  await pal('adopt')
  await shot('fish')
  await pal('choose-fox')
  await pal('adopt')
  await shot('fox')
  await pal('dismiss')
  await click('theme')
  await p.goto(origin+'/case.html')
  await p.waitForSelector('#beforeResult')
  await shot('case')
  await p.goto(origin+'/about.html')
  await shot('story',true)
  await p.setViewportSize({width:390,height:844})
  await p.goto(origin+'/#partners')
  await p.locator('dialog[open] [data-pal="dismiss"]').waitFor()
  await shot('mobile')
  await pal('dismiss')
  await p.locator('.cyp-dock').waitFor()
  await shot('phone-board')
  assert.deepEqual(errors,[])
  console.log('PASS · local gallery · '+out)
}finally{
  await browser?.close()
  await server.shutdown()
  rmSync(dir,{recursive:true,force:true})
}
