// Run with playwright-core on the module path or set COYDE_PLAYWRIGHT to its index.mjs.
// This fixture never starts CoYde or reaches a model. All project snapshots are synthetic.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile, mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const {chromium}=await import(process.env.COYDE_PLAYWRIGHT?pathToFileURL(process.env.COYDE_PLAYWRIGHT).href:'playwright-core')
const ui=fileURLToPath(new URL('../ui/', import.meta.url))
const dest=process.env.COYDE_SCREENSHOTS
const styles=process.env.COYDE_FIXTURE_UI||ui
const html=studio=>`<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,"><link rel="stylesheet" href="/${studio?'studio':'style'}.css">
<link rel="stylesheet" href="/companions.css"><script type="module" src="/fixture.js"></script></head>
<body><aside id="sidebar"><div class="brand">CoYde</div><button data-pets class="nav">工作伙伴</button>
<div id="projects" class="history">Projects</div><footer class="side-footer">Local</footer></aside>
<main><header id="${studio?'topbar':'top'}"><button id="toggle">Theme</button></header>
<div class="stage"><button id="project">Dispatch</button></div></main>
<dialog id="dialog"></dialog></body></html>`
const fixture=`import {initCompanions} from '/companions.js'
window.pets=initCompanions()
window.once=window.pets===initCompanions()
document.querySelector('#toggle').onclick=()=>document.body.classList.toggle('dark')
document.querySelector('#project').onclick=()=>document.body.dataset.click='ok'`
const files=new Map([['/', ['text/html',html(false)]], ['/studio.html', ['text/html',html(true)]],
  ['/fixture.js',['text/javascript',fixture]]])
for (const path of ['companions.js','companions.css','style.css','studio.css']) {
  const root=path.startsWith('companions.')?ui:styles
  files.set('/'+path,[path.endsWith('.js')?'text/javascript':'text/css',await readFile(join(root,path))])
}
const server=createServer((req,res)=>{
  if(!files.has(req.url))return res.writeHead(404).end()
  const [type,body]=files.get(req.url)
  res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'"})
  res.end(body)
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const errors=[]
let browser
try{
  browser=await chromium.launch({channel:process.env.COYDE_BROWSER||'chrome',headless:true})
  const page=await browser.newPage({viewport:{width:1440,height:930}})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===origin&&files.has(url.pathname))return route.continue()
    errors.push('unexpected network request '+url.pathname)
    return route.abort()
  })
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  page.setDefaultTimeout(4500)
  const key='coyde.companions.v1'
  const prefs=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)
  const shot=async name=>{
    if(!dest)return
    await mkdir(dest,{recursive:true})
    await page.screenshot({path:join(dest,name+'.png'),animations:'disabled'})
  }
  const click=async name=>(await panel.isVisible()?panel:page).locator(`[data-pal="${name}"]:visible`).first().click()
  const panel=page.locator('.cyp-dialog')
  const dock=page.locator('.cyp-dock')
  const border=page.locator('.cyp-frame')
  const open=()=>page.locator('[data-pets]').click()
  const checkFit=async()=>{
    const overflow=await page.evaluate(()=>['body','main','.cyp-dialog[open]','.cyp-dock'].filter(sel=>{
      const el=document.querySelector(sel)
      return el && el.scrollWidth>el.clientWidth+1
    }))
    assert.deepEqual(overflow,[])
  }
  await page.goto(origin)
  assert.equal(await page.evaluate(()=>window.once),true)
  assert.equal(await page.locator('dialog').count(),1,'Do not add a second dialog while the host owns its forms')
  assert.equal(await border.count(),1)
  assert.equal(await border.getAttribute('data-frame'),'blue')
  assert.equal(await border.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
  assert.equal(await dock.isVisible(),false)
  await page.locator('#project').click()
  assert.equal(await page.getAttribute('body','data-click'),'ok')
  await open()
  await checkFit()
  await shot('choose')
  await click('greet')
  assert.equal((await prefs())?.active??null,null)
  await click('pause')
  assert.equal((await prefs()).paused,true)
  await click('pause')
  assert.equal((await prefs()).paused,false)
  await click('adopt')
  assert.equal((await prefs()).active,'dragon')
  assert.equal((await prefs()).frame,'dragon')
  await click('pat')
  assert.equal((await prefs()).xp.dragon,1)
  await shot('dragon')
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'detached'})
  await dock.waitFor()
  await click('collapse')
  await page.reload()
  assert.equal((await prefs()).collapsed,true)
  await click('collapse')
  await click('pat')
  assert.equal((await prefs()).xp.dragon,2)
  for(let i=0;i<6;i++)await click('pat')
  assert.match(await dock.locator('.cyp-id').innerText(),/Lv\. 2/)
  await page.locator('#toggle').click()
  await open()
  await click('choose-fish')
  assert.equal((await prefs()).active,'dragon','preview must not switch companions')
  await click('greet')
  assert.equal((await prefs()).xp.dragon,8)
  assert.equal((await prefs()).xp.fish,0)
  await click('adopt')
  assert.equal((await prefs()).frame,'fish')
  await shot('fish')
  await click('frame-blue')
  assert.equal((await prefs()).active,'fish')
  assert.equal(await border.getAttribute('data-frame'),'blue')
  await click('frame-fish')
  await click('dismiss')
  const update=(status,task='running',revision=1,mode='native')=>page.evaluate(
    data=>window.pets.update(data),
    {id:'secret-synthetic-id',lead:'codex',status,mode,revision,tasks:[{id:'private-synthetic-task',status:task,attempts:1,owner:'zcode'}]})
  await update('running')
  assert.match(await dock.innerText(),/ZCode|执行/)
  await update('reviewing','done',2)
  const earned=(await prefs()).xp.fish
  assert.ok(earned>0)
  await update('reviewing','done',2)
  await update('ready','done',3)
  assert.equal((await prefs()).xp.fish,earned)
  await update('accepted','done',4)
  const complete=(await prefs()).xp.fish
  assert.ok(complete>earned)
  await page.reload()
  await update('running')
  await update('accepted','done',4)
  await update('running','running',5,'demo')
  await update('accepted','done',6,'demo')
  assert.equal((await prefs()).xp.fish,complete)
  assert.doesNotMatch(JSON.stringify(await prefs()),/secret-synthetic-id|private-synthetic-task/)
  const direct=status=>page.evaluate(value=>window.pets.update({
    id:'direct-job',status:value==='done'?'reviewing':'running',mode:'api',lead:'lead',
    revision:value==='done'?2:1,tasks:[{id:'task',owner:'deputy',attempts:1,status:value}]
  }),status)
  await direct('running')
  assert.match(await dock.innerText(),/副手/)
  assert.equal(await dock.locator('.cyp-prop').isVisible(),true)
  await direct('done')
  assert.equal((await prefs()).xp.fish,complete+2)
  await page.evaluate(()=>{
    const bar=document.querySelector('#sidebar')
    bar.querySelector('.cyp-dock')?.remove()
    bar.innerHTML=bar.innerHTML
    document.documentElement.lang='en'
  })
  await dock.waitFor()
  await open()
  assert.match(await panel.innerText(),/Companions/i)
  await click('choose-fox')
  await click('adopt')
  await page.evaluate(()=>window.pets.update({id:'review',status:'ready',mode:'api',lead:'lead',revision:5,tasks:[]}))
  assert.equal(await panel.locator('.cyp-check').isVisible(),false)
  await page.evaluate(()=>window.pets.update({id:'review',status:'accepted',mode:'api',lead:'lead',revision:6,tasks:[]}))
  assert.equal(await panel.locator('.cyp-check').isVisible(),true)
  await click('dismiss')
  await page.setViewportSize({width:390,height:844})
  await page.locator('main .cyp-dock').waitFor()
  await checkFit()
  await page.locator('.cyp-dock [data-pal="open"]').click()
  await checkFit()
  await shot('fox-phone')
  await click('frame-off')
  assert.equal(await border.isVisible(),false)
  await click('dismiss')
  await page.goto(origin+'/studio.html')
  await page.locator('main .cyp-dock').waitFor()
  assert.equal((await prefs()).active,'fox')
  assert.equal(await border.isVisible(),false)
  await page.locator('.cyp-dock [data-pal="open"]').click()
  await page.setViewportSize({width:320,height:640})
  await checkFit()
  assert.ok(await panel.evaluate(el=>el.scrollHeight<=el.clientHeight))
  await click('frame-fox')
  await click('disable')
  assert.equal(await dock.isVisible(),false)
  assert.equal(await border.isVisible(),false)
  await page.setViewportSize({width:1280,height:780})
  await page.reload()
  assert.equal(await dock.isVisible(),false)
  assert.equal((await prefs()).xp.fish,complete+2)
  await page.evaluate(key=>localStorage.setItem(key,'{"active":"__proto__","frame":"constructor"}'),key)
  await page.reload()
  assert.equal(await dock.isVisible(),false)
  assert.equal(await border.getAttribute('data-frame'),'blue')
  await page.emulateMedia({reducedMotion:'reduce'})
  await open()
  await click('choose-fox')
  await click('adopt')
  await page.waitForFunction(()=>!document.querySelector('.cyp-dialog').getAnimations({subtree:true}).some(a=>a.effect.getTiming().iterations===Infinity))
  await page.evaluate(()=>window.pets.destroy())
  assert.equal(await panel.count(),0)
  assert.equal(await dock.count(),0)
  assert.equal(await border.count(),0)
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage blocked','SecurityError')}}))
  await page.reload()
  await open()
  assert.match(await panel.innerText(),/临时模式/)
  await click('adopt')
  await click('pat')
  await click('dismiss')
  assert.equal(await dock.isVisible(),true)
  assert.deepEqual(errors,[])
  console.log('Companions passed · adoption, independent borders, pat, work XP, replay protection, persistence, layout, motion, CSP')
}finally{
  await browser?.close()
  await new Promise(resolve=>server.close(resolve))
}
