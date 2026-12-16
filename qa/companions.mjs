// Exercise both real pages from a clean, loopback-only demo workspace. Never start a CLI or a model.
import assert from 'node:assert/strict'
import {mkdir, mkdtemp, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {startServer} from '../bin/serve.mjs'

const {chromium}=await import(process.env.COYDE_PLAYWRIGHT?pathToFileURL(process.env.COYDE_PLAYWRIGHT):'playwright-core')
const output=process.env.COYDE_SCREENSHOTS
if(output)await mkdir(output,{recursive:true})
const dir=await mkdtemp(join(output||tmpdir(),'coyde-companions-'))
const key='coyde.companions.v1'
const kinds=['dragon','fish','fox']
let server,browser
try{
  server=await startServer({dir,port:0,direct:true,providerCall:async()=>{throw Error('Unexpected model call')}})
  const origin='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({channel:process.env.COYDE_BROWSER||'chrome',headless:true})
  const page=await browser.newPage({viewport:{width:1440,height:930}})
  const errors=[]
  const portraits=new Set()
  let broken=false
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin){
      errors.push('External request '+url.origin)
      return route.abort()
    }
    if(broken&&url.pathname==='/dragon-happy.png')return route.fulfill({status:200,contentType:'image/png',body:'invalid'})
    return route.continue()
  })
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  page.on('response',res=>{
    const path=new URL(res.url()).pathname
    if(res.status()>=400)errors.push([path,res.status()])
    if(path.endsWith('.png')&&res.headers()['content-type']?.startsWith('image/png'))portraits.add(path)
  })
  page.setDefaultTimeout(6000)
  const dock=page.locator('.cyp-dock')
  const panel=page.locator('.cyp-dialog')
  const frame=page.locator('.cyp-frame')
  const button=name=>page.locator(`[data-do="${name}"]:visible`).first()
  const pal=name=>panel.locator(`[data-pal="${name}"]:visible`)
  const rail=name=>dock.locator(`[data-pal="${name}"]:visible`)
  const prefs=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)
  const setPrefs=async options=>{
    await page.evaluate(([key,options])=>localStorage.setItem(key,JSON.stringify(options)),[key,options])
    await page.reload()
  }
  const dismiss=async()=>{
    await pal('dismiss').click()
    await panel.waitFor({state:'detached'})
  }
  const home=async(path='/')=>{
    await page.goto(origin+path)
    await page.locator('[data-pets]').waitFor({state:'attached'})
  }
  const shot=async name=>{
    await page.evaluate(async()=>{
      await document.fonts.ready
      await Promise.all([...document.images].map(img=>img.decode()))
    })
    if(output)await page.screenshot({path:join(output,'pals-'+name+'.png'),animations:'disabled'})
  }
  const size=async(width,height)=>{
    await page.setViewportSize({width,height})
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  }
  const layout=async()=>{
    const report=await page.evaluate(()=>{
      const problems=[]
      const q=s=>document.querySelector(s)
      const rect=el=>el.getBoundingClientRect()
      const dialog=q('.cyp-dialog[open]')
      const dock=q('.cyp-dock')
      const visible=el=>el&&el.clientWidth&&el.clientHeight
      for(const node of document.querySelectorAll('body,main,#sidebar,.cyp-dock,dialog[open],.cyp-choices,.cyp-toolbar,.cyp-option,.cyp-title,.cyp-controls')){
        if(visible(node)&&node.scrollWidth>node.clientWidth+1)problems.push('Overflow '+(node.id||node.className)+' by '+(node.scrollWidth-node.clientWidth)+'px')
      }
      if(dialog){
        const choices=[...dialog.querySelectorAll('.cyp-option')]
        if(choices.length!==3)problems.push('Missing portrait choices')
        for(const option of choices){
          const art=rect(option.querySelector('.cyp-portrait'))
          const text=rect(option.querySelector('.cyp-title'))
          if(art.bottom>text.top+1||Math.abs(art.width-art.height)>1)problems.push('Crowded or stretched portrait')
          if(art.width<(innerWidth>1000?220:Math.min(90,innerWidth*.25)))problems.push('Chooser too small')
        }
        if(innerHeight>=640&&dialog.scrollHeight>dialog.clientHeight+1)problems.push('Unnecessary chooser scroll')
      }else if(visible(dock)){
        const box=rect(dock)
        if(box.left<0||box.right>innerWidth+1||box.top<0||box.bottom>innerHeight+1)problems.push('Dock outside viewport')
        const rail=q('#sidebar')
        if(rail.contains(dock)&&innerHeight>=720&&rail.scrollHeight>rail.clientHeight+1)problems.push('Sidebar is clipped')
        const picture=dock.querySelector('.cyp-portrait')
        if(visible(picture)&&rail.contains(dock)&&innerWidth>=1180&&innerHeight>=768&&rect(picture).width<183)problems.push('Dock too small')
        for(const el of document.querySelectorAll('#project,.workspace,.stage,#composer,#messages,#projects,.history,.side-footer,#sidebar footer,#top,#topbar')){
          if(!visible(el))continue
          const r=rect(el)
          if(Math.min(r.bottom,box.bottom)>Math.max(r.top,box.top)+1&&Math.min(r.right,box.right)>Math.max(r.left,box.left)+1)problems.push('Dock obscures '+(el.id||el.className))
        }
        for(const el of dock.querySelectorAll('button')){
          if(!visible(el))continue
          const b=rect(el)
          if(!el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)))problems.push('Covered '+el.dataset.pal)
        }
      }
      return problems
    })
    assert.deepEqual(report,[],JSON.stringify(page.viewportSize())+' '+report.join(', '))
  }
  const imageReady=(scope,id)=>scope.locator(`.cyp-portrait[data-kind="${id}"] img.cyp-happy`).waitFor({state:'attached'})
  const changed=async(scope,id)=>{
    const target=scope.locator(`.cyp-portrait[data-kind="${id}"]`)
    await target.locator('.cyp-gain').filter({hasText:'+1 XP'}).waitFor()
    await page.waitForFunction(el=>getComputedStyle(el.querySelector('.cyp-happy')).opacity==='1',await target.elementHandle())
    assert.equal(await scope.locator('.cyp-portrait[data-reaction]').count(),1)
  }
  const update=async(status,task='running',revision=1,mode='native')=>page.evaluate(async data=>{
    const {initCompanions}=await import('/companions.js')
    initCompanions().update(data)
  },{id:'secret-synthetic-id',lead:mode==='api'?'lead':'codex',status,mode,revision,
    tasks:[{id:'private-synthetic-task',status:task,attempts:1,owner:mode==='api'?'deputy':'zcode'}]})

  await home()
  assert.equal(await page.locator('dialog').count(),1)
  assert.equal(await frame.getAttribute('data-frame'),'blue')
  assert.equal(await frame.evaluate(el=>getComputedStyle(el).pointerEvents),'none')
  assert.equal(await dock.isVisible(),true,'New installs must show the silver dragon')
  await imageReady(dock,'dragon')
  assert.equal(await dock.locator('.cyp-rest').getAttribute('src'),'/dragon.png')
  assert.match(await dock.innerText(),/演练待启动/)
  assert.equal(portraits.has('/fox-happy.png'),false)
  await layout()
  await shot('welcome')
  // Moving a portrait must never earn XP or leave the controls off-screen.
  const drag=async (x,y)=>{
    const box=await rail('pat').boundingBox()
    await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5)
    await page.mouse.down()
    await page.mouse.move(x,y,{steps:10})
    await page.mouse.up()
  }
  const isFloating=()=>dock.evaluate(el=>el.classList.contains('cyp-floating'))
  await drag(650,390)
  assert.ok(await isFloating(),'drag out of sidebar')
  assert.equal((await prefs()).xp.dragon,0)
  assert.equal(await dock.locator('.cyp-float-xp:visible').innerText(),'0 / 8')
  const moved=await dock.boundingBox()
  assert.ok(moved.width>=280 && Math.abs(moved.x+moved.width/2-650)<2)
  await page.reload()
  await imageReady(dock,'dragon')
  const restored=await dock.boundingBox()
  assert.ok(Math.abs(moved.x-restored.x)<1 && Math.abs(moved.y-restored.y)<1)
  await rail('float').press('ArrowRight')
  assert.ok((await dock.boundingBox()).x>restored.x)
  await drag(1438,928)
  const edge=await dock.boundingBox()
  assert.ok(edge.x+edge.width<=1436 && edge.y+edge.height<=926)
  await shot('floating')
  await size(390,844)
  assert.equal(await isFloating(),false)
  await layout()
  await size(1440,930)
  assert.ok(await isFloating())
  await rail('float').click()
  assert.equal(await isFloating(),false)
  assert.equal(await dock.locator('.cyp-float-xp:visible').count(),0)
  await rail('float').click()
  assert.ok(await isFloating())
  await rail('collapse').click()
  assert.equal(await rail('pat').count(),0)
  await rail('collapse').click()
  await rail('float').press('Escape')
  assert.equal(await isFloating(),false)
  assert.equal((await prefs()).xp.dragon,0)
  await layout()
  await rail('pat').click()
  await changed(dock,'dragon')
  assert.equal((await prefs()).xp.dragon,1)
  await shot('pet')
  await dock.locator('.cyp-portrait[data-reaction]').waitFor({state:'detached'})
  await page.locator('[data-pets]').click()
  await layout()
  await shot('choose')
  await pal('adopt').click()
  assert.equal((await prefs()).active,'dragon')
  await pal('pause').click()
  assert.equal((await prefs()).paused,true)
  await pal('pause').click()
  for(const id of kinds){
    if(id!=='dragon')await pal('choose-'+id).click()
    await imageReady(panel,id)
    const old=await prefs()
    await pal('pat').click()
    await changed(panel,id)
    assert.equal((await prefs()).xp[id],old.xp[id]+1)
    assert.equal((await prefs()).active,old.active,'Preview must not switch the adopted companion')
    await shot('smile-'+id)
    if(id!=='dragon')await pal('adopt').click()
    assert.equal((await prefs()).active,id)
    assert.equal((await prefs()).frame,id)
  }
  await pal('frame-blue').click()
  assert.equal((await prefs()).active,'fox')
  assert.equal(await frame.getAttribute('data-frame'),'blue')
  await dismiss()
  const clean=await page.evaluate(async kinds=>{
    const results=[]
    for(const id of kinds){
      const frames=[]
      for(const suffix of ['','-happy']){
        const img=new Image()
        img.src='/'+id+suffix+'.png'
        await img.decode()
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=160
        const ctx=canvas.getContext('2d')
        ctx.drawImage(img,0,0,160,160)
        const pixels=ctx.getImageData(0,0,160,160).data
        const transparent=pixels.filter((v,i)=>i%4===3&&v<12).length
        if(img.naturalWidth<768||img.naturalWidth!==img.naturalHeight||transparent<500||transparent>21000)results.push('Invalid transparent square '+img.src)
        frames.push(pixels)
      }
      const differences=frames[0].filter((v,i)=>Math.abs(v-frames[1][i])>30).length
      if(differences<200)results.push('No expression change '+id)
    }
    return results
  },kinds)
  assert.deepEqual(clean,[])
  for(const id of kinds)for(const suffix of ['','-happy'])assert.ok(portraits.has('/'+id+suffix+'.png'))
  await rail('collapse').click()
  await page.reload()
  assert.equal((await prefs()).collapsed,true)
  await layout()
  await rail('collapse').click()
  await update('running')
  assert.match(await dock.innerText(),/ZCode|执行/)
  await update('reviewing','done',2)
  const earned=(await prefs()).xp.fox
  assert.equal(earned,3)
  await update('reviewing','done',2)
  await update('ready','done',3)
  assert.equal((await prefs()).xp.fox,earned)
  await update('accepted','done',4)
  assert.equal((await prefs()).xp.fox,8)
  assert.match(await dock.innerText(),/Lv\. ?2/)
  assert.equal((await dock.innerText()).match(/Lv\. ?2/g)?.length,1)
  assert.equal(await dock.locator('.cyp-status').textContent(),'升级啦！')
  await page.reload()
  await update('running')
  await update('accepted','done',4)
  await update('running','running',5,'demo')
  await update('accepted','done',6,'demo')
  assert.equal((await prefs()).xp.fox,8)
  await update('running','running',1,'api')
  assert.match(await dock.innerText(),/副手/)
  await update('decision','done',2,'api')
  assert.equal((await prefs()).xp.fox,10)
  assert.doesNotMatch(JSON.stringify(await prefs()),/secret-synthetic-id|private-synthetic-task/)
  for(const pageName of ['board','studio']){
    await home(pageName==='board'?'/':'/studio.html')
    for(const [lang,dark] of [['zh',false],['en',true],['zh',true],['en',false]]){
      if(await page.evaluate(lang=>!document.documentElement.lang.startsWith(lang),lang))await button('language').click()
      if(await page.evaluate(()=>document.body.classList.contains('dark'))!==dark)await button('theme').click()
      await page.waitForFunction(([lang,dark])=>document.documentElement.lang.startsWith(lang)&&document.body.classList.contains('dark')===dark,[lang,dark])
      for(const [w,h] of [[1600,1000],[1440,900],[1366,768],[1280,720],[1024,768],[800,680],[768,1024],[390,844],[320,640],[568,320]]){
        await size(w,h)
        await layout()
        const capture=[1440,390].includes(w)&&((lang==='zh'&&!dark)||(lang==='en'&&dark))
        const suffix=pageName+'-'+w+'-'+lang+(dark?'-dark':'')
        if(capture)await shot(suffix)
        if(![1440,390,320,568].includes(w))continue
        await rail('open').click()
        await imageReady(panel,'fox')
        await layout()
        assert.match(await panel.innerText(),lang==='en'?/Companions/:/工作伙伴/)
        if(capture)await shot(suffix+'-chooser')
        await dismiss()
      }
    }
  }
  await size(1280,800)
  await setPrefs({active:'fish',frame:'dragon',collapsed:false,paused:true,xp:{dragon:1,fish:25,fox:4},seen:['abc']})
  await imageReady(dock,'fish')
  assert.match(await dock.innerText(),/Lv\. ?4/)
  assert.equal(await frame.getAttribute('data-frame'),'dragon')
  await rail('pat').click()
  await changed(dock,'fish')
  assert.equal((await prefs()).xp.fish,26)
  await rail('float').click()
  assert.ok(await isFloating())
  await rail('pat').click()
  assert.equal(await dock.locator('.cyp-float-xp:visible').innerText(),'3 / 8')
  await rail('float').click()
  await rail('open').click()
  await pal('frame-off').click()
  assert.equal(await frame.isVisible(),false)
  await pal('disable').click()
  await page.reload()
  assert.equal(await dock.isVisible(),false)
  assert.equal((await prefs()).xp.fish,27)
  await setPrefs({active:null,frame:'off',xp:{fox:19}})
  assert.equal(await dock.isVisible(),false,'Legacy opt-out must survive migration')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.locator('[data-pets]').click()
  await pal('choose-fox').click()
  await pal('adopt').click()
  await imageReady(panel,'fox')
  await pal('pat').click()
  await changed(panel,'fox')
  assert.deepEqual(await panel.evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.animationName||a.transitionProperty)),[])
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'detached'})
  broken=true
  await setPrefs({active:'dragon',frame:'blue'})
  await rail('pat').click()
  await dock.locator('.cyp-gain').filter({hasText:'+1 XP'}).waitFor()
  assert.equal(await dock.locator('.cyp-rest').evaluate(img=>img.complete&&img.naturalWidth>0&&getComputedStyle(img).opacity==='1'),true)
  assert.equal(await dock.locator('.cyp-happy').count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS · six transparent portraits, responsive layouts on both pages, reactions, isolated XP, persistence, legacy opt-out, frame controls and CSP')
}finally{
  await browser?.close()
  await server?.shutdown()
  await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100})
}
