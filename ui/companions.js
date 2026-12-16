const kinds=['dragon','fish','fox']
const frames=['blue',...kinds,'off']
const key='coyde.companions.v1'
const t=(zh,en)=>document.documentElement.lang.startsWith('en')?en:zh
const label=id=>({
  dragon:t('GPT 龙娘','GPT Dragon'), fish:t('DeepSeek 鲸娘','DeepSeek Whale'), fox:t('GLM 狐娘','GLM Fox')
})[id]
const fullName=id=>({
  dragon:t('GPT 银白龙娘','GPT Silver Dragon'), fish:t('DeepSeek 鲸鱼女仆','DeepSeek Whale Maid'), fox:t('GLM 黑白狐娘','GLM Moon Fox')
})[id]
const frameName=id=>({
  blue:t('星轨','Orbit'), dragon:t('紫晶','Iris'), fish:t('潮汐','Tide'), fox:t('月影','Luna'), off:t('无边框','Off')
})[id]
const paths={
  pop:'M13 4h7v7m0-7-9 9m-1-8H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
  pin:'M3 5h18v14H3Zm6 0v14m9-7h-6m3-3-3 3 3 3',
  dismiss:'M6 6l12 12M18 6 6 18', less:'M5 12h14', more:'M5 12h14M12 5v14',
  check:'m5 12 5 5L20 7', arrow:'m9 5 7 7-7 7',
  heart:'M20 5.7a5 5 0 0 0-7.1 0l-.9 1-.9-1a5 5 0 0 0-7.1 7.1l8 7.6 8-7.6a5 5 0 0 0 0-7.1Z',
  frame:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M7 8h10v8H7Z',
  spark:'m10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm9 11 .9 3 3.1 1-3.1 1-.9 3-1-3-3-1 3-1Z',
  pause:'M8 5v14M16 5v14',play:'M7 4v16l13-8Z'
}
const icon=(name,size=17)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`

const corners={
  blue:`<path d="M2 44V16L16 2h112M4 28l20-21h13l5 4h24L75 3"/>
    <path d="m17 16 3-5 3 5-3 5Z" fill="currentColor"/><circle cx="85" cy="8" r="1.5" fill="var(--cyp-glint)"/>`,
  dragon:`<path d="M2 55V27Q2 5 25 4h118M7 32Q9 11 24 10q11-1 11 5t-6 3q-2-3 1-4M36 10q11 8 18-2 6-7 13 0 4 3 8 1L96 3"/>
    <path d="m18 13 2.3 6L26 21l-5.7 2L18 29l-2.2-6L10 21l5.8-2Z" fill="var(--cyp-glint)" stroke="none"/>
    <circle cx="42" cy="7" r="1.8" fill="var(--cyp-glint)" stroke="none"/>`,
  fish:`<path d="M2 57Q16 45 6 30T14 5C40-4 51 20 76 8T121 3M5 25Q10 8 20 11t3 8q-3-1-1-4M30 10q26 16 55-1T139 6"/>
    <circle cx="14" cy="29" r="2.5"/><circle cx="38" cy="18" r="1.4" fill="var(--cyp-glint)"/>
    <path d="M74 7q-20 8-32 2c-9-4-13-4-18-5 19-6 38 6 50 3Z" fill="currentColor" opacity=".7"/>`,
  fox:`<path d="M2 52Q6 9 41 8T122 2M7 32Q13 7 66 13L99 4"/>
    <path d="M7 17Q3 7 15 2c1 7-2 12-8 15Zm9 8q1-11 13-11-1 9-13 11Zm17-16Q48 1 54 5q-6 5-21 4Z" stroke="none" fill="var(--cyp-glint)"/>
    <path d="M24 11Q31 3 32 2 20 2 17 8Zm30 5q12 2 19-5-9 0-19 5Z" fill="currentColor"/>`
}
function edging(id){
  return ['nw','ne','sw','se'].map(position=>`<svg class="cyp-${position}" viewBox="0 0 146 60" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5">${corners[id]}</svg>`).join('')
}



const level=xp=>1+Math.floor(xp/8)
const nameOf=agent=>agent==='codex'?'Codex':agent==='zcode'?'ZCode':
  agent==='lead'?t('主控','Lead'):agent==='deputy'?t('副手','Deputy'):''
const motto=id=>({
  dragon:t('陪你写完这一行','One more line together'),
  fish:t('茶泡好啦','Your tea is ready'),
  fox:t('我可没睡着','Still awake!')
})[id]
const purr=(id,n)=>({
  dragon:[t('角要摸歪啦','Mind the horns!'),t('今天不喷火','No fire today'),t('再摸一下？','One more pat?')],
  fish:[t('你在摸鱼！','Caught you!'),t('茶要洒啦','Careful, hot tea!'),t('我不告密','Our secret')],
  fox:[t('耳朵好痒','That tickles!'),t('嘘，别叫醒我','Five more minutes'),t('尾巴给你靠','Lean on my tail')]
})[id][(n-1)%3]
function caption(job,id){
  const demo=job?.mode==='demo'
  const lead=nameOf(job?.lead)||t('主 Agent','Lead')
  const tasks=job?.tasks||[]
  const running=tasks.find(task=>task.status==='running')
  const actor=nameOf(running?.owner)||t('任务','Task')
  const count=tasks.length?` ${tasks.filter(task=>task.status==='done').length}/${tasks.length}`:''
  const greeting={
    preview:t('演练待启动','Preview ready'),
    draft:t('草稿待派发','Draft ready'),
    queued:t('排队中，先伸个懒腰','Queued, time for a stretch'),
    planning:t(lead+' 在拆任务',lead+' is planning'),
    awaiting:t('分工待确认','Check the plan'),
    decision:t('待原会话复核','Session review'),
    running:t(actor+' 执行中',actor+' running')+count,
    reviewing:t(lead+' 在复核',lead+' reviewing')+count,
    ready:t('待你验收','Ready for review')+count,
    accepted:t('已验收，收工！','Accepted! Time to rest'),
    changes:t('还要改一点','Changes requested'),
    cancelled:t('任务已取消','Cancelled'),
    interrupted:t('中断了，看看日志','Interrupted, check the log'),
    failed:t('失败了，看看日志','Failed, check the log')
  }
  const state=job?.status
  if(!state||!Object.hasOwn(greeting,state))return motto(id)
  return (demo&&state!=='preview'?t('演练 · ','Demo · '):'')+greeting[state]
}

// Only short replay markers are saved. No task bodies, titles or project identifiers go into preferences.
function marker(source){
  let value=2166136261
  for(let i=0;i<source.length;i++)value=Math.imul(value^source.charCodeAt(i),16777619)
  return (value>>>0).toString(36)
}
function rewards(prev,job,seen){
  if(!prev||!job?.id||job.id!==prev.id||prev.mode!==job.mode||!['native','api'].includes(job.mode)||job.revision<prev.revision)return 0
  let gained=0
  function credit(source,amount){
    const stamp=marker(JSON.stringify([job.mode,job.id,source]))
    if(seen.includes(stamp))return
    gained+=amount
    seen.push(stamp)
  }
  const before=new Map(prev.tasks.map(task=>[task.id,task.status]))
  for(const task of job.tasks){
    if(task.status==='done'&&before.has(task.id)&&before.get(task.id)!=='done')credit([task.id,task.attempts],2)
  }
  if(job.status==='accepted'&&prev.status!=='accepted')credit('accepted',5)
  if(seen.length>160)seen.splice(0,seen.length-160)
  return gained
}
function preferences(){
  let data,local=true
  try{data=JSON.parse(localStorage.getItem(key))}catch(e){local=e.name==='SyntaxError'}
  const xp={}
  for(const id of kinds)xp[id]=Number.isSafeInteger(data?.xp?.[id])&&data.xp[id]>0?data.xp[id]:0
  return {local,options:{
    active:kinds.includes(data?.active)?data.active:null,
    frame:frames.includes(data?.frame)?data.frame:'blue',
    // In v0.1.1 disabling both controls wrote active:null and frame:'off'.
    hidden:data?.hidden===true||(data?.hidden===undefined&&data?.active===null&&data?.frame==='off'),
    collapsed:data?.collapsed===true,
    floating:validPoint(data?.floating)?{x:data.floating.x,y:data.floating.y}:null,
    paused:data?.paused===true,
    seen:Array.isArray(data?.seen)?data.seen.filter(v=>typeof v==='string'&&/^[a-z0-9]{1,7}$/.test(v)).slice(-160):[],
    xp
  }}
}

const validPoint=p=>p&&[p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)

function control(action,content,style='',title='',attrs=''){
  return `<button type="button" data-pal="${action}" class="${style}" ${title?`aria-label="${title}" title="${title}"`:''} ${attrs}>${content}</button>`
}

// Only the visible and selected companions need their second expression decoded.
// Attach the second image after decoding so a bad or delayed response never hides the first.
const warming=new WeakSet()
function prepareSmile(art){
  if(!art||warming.has(art))return
  warming.add(art)
  const img=new Image()
  img.className='cyp-happy'
  img.alt=''
  img.draggable=false
  img.decoding='async'
  img.src='/'+art.dataset.kind+'-happy.png'
  img.decode().then(()=>{
    if(art.isConnected&&img.naturalWidth)art.querySelector('.cyp-images').append(img)
  }).catch(()=>warming.delete(art))
}
function portrait(id){
  return `<span class="cyp-portrait" data-kind="${id}">
    <span class="cyp-images"><img class="cyp-rest" src="/${id}.png" alt="${fullName(id)}" draggable="false" decoding="async"></span>
    <span class="cyp-gain" aria-hidden="true" hidden></span>
  </span>`
}
function meter(id,xp){
  return `<span class="cyp-meter">
    <b>Lv. ${level(xp)}</b>
    <progress aria-label="${t('成长值','Growth')}" max="8" value="${xp%8}"></progress>
    <span>${xp%8} / 8 XP</span>
  </span>`
}
function dockContent(id,options){
  const small=options.collapsed
  return `${small?'':control('pat',portrait(id),'cyp-tap',t('摸摸','Pet ')+label(id))}
    <div class="cyp-strip">
      ${control('open',`<span class="cyp-id">${icon('spark',15)}<span>${label(id)}</span><b>Lv. ${level(options.xp[id])}</b></span>
        <span class="cyp-status"></span><span class="cyp-float-xp"></span>`,'cyp-name',t('打开工作伙伴','Open companions'))}
      ${control('float',icon('pop',16),'cyp-icon cyp-float',t('悬浮伙伴','Float companion'))}
      ${control('collapse',icon(small?'more':'less',16),'cyp-icon',small?t('展开伙伴','Expand companion'):t('收起伙伴','Minimize companion'))}
    </div>`
}
const titles={
  dragon:['GPT','银白龙娘','Silver dragon'],fish:['DeepSeek','鲸鱼女仆','Whale maid'],fox:['GLM','黑白狐娘','Moon fox']
}
function chooser(options,local){
  const {paused,frame}=options
  return `<div class="cyp-header">
    <h2 id="cyp-title">${icon('spark',21)}${t('工作伙伴','Companions')}</h2>
    <div class="cyp-actions">
      ${control('pause',icon(paused?'play':'pause',16),'cyp-icon',paused?t('恢复动画','Resume motion'):t('暂停动画','Pause motion'))}
      ${control('dismiss',icon('dismiss',20),'cyp-icon',t('关闭面板','Close panel'))}
    </div>
  </div>
  <div class="cyp-choices" role="group" aria-label="${t('选择伙伴','Choose a companion')}">
    ${kinds.map(kind=>{
      const [name,zh,en]=titles[kind]
      return control('choose-'+kind,portrait(kind)+`<span class="cyp-title"><strong>${name}</strong><span>${t(zh,en)}</span></span>`,
        'cyp-option',fullName(kind),'aria-pressed="false"')
    }).join('')}
  </div>
  <div class="cyp-pad">
    <div class="cyp-toolbar">
      <div class="cyp-info">
        <p class="cyp-status" role="status"></p>
        <div class="cyp-gauge"></div>
      </div>
      <div class="cyp-controls">
        ${control('pat',icon('heart',17)+t('摸摸头','Pet'),'cyp-cta')}
        ${control('adopt',icon('check',17)+t('领养她','Adopt'),'cyp-cta cyp-primary')}
      </div>
    </div>
    <p class="cyp-hint">${t('摸头 +1 XP · 完成真实子任务 +2 XP · 验收 +5 XP','Pet +1 XP · Live task +2 XP · Project accepted +5 XP')}</p>
    <div class="cyp-borders">
      <h3>${icon('frame',17)}${t('工作台边框','Workspace border')}</h3>
      <div class="cyp-swatches" role="group" aria-label="${t('选择工作台边框','Choose a border')}">
        ${frames.map(kind=>control('frame-'+kind,`<span class="cyp-sample" data-frame="${kind}"></span>${frameName(kind)}`,'cyp-swatch','',
          `aria-pressed="${kind===frame}"`)).join('')}
      </div>
    </div>
  </div>
  <div class="cyp-footer">
    <span>${local?t('仅存本机','Local only'):t('临时模式','Session only')} · ${t('伙伴不影响 Agent 分工','Agent roles stay unchanged')}</span>
    ${control('disable',t('关闭伙伴与边框','Disable both'),'cyp-disable')}
  </div>`
}

let instance
export function initCompanions(){
  if(instance)return instance
  let {local,options}=preferences()
  const current=()=>options.hidden?null:options.active||'dragon'
  let picked=options.active||'dragon',job=null
  const bar=document.getElementById('sidebar')
  const main=document.querySelector('main')
  const edge=document.createElement('div')
  const dock=document.createElement('section')
  const panel=document.createElement('dialog')
  edge.className='cyp-frame'
  edge.setAttribute('aria-hidden','true')
  dock.className='cyp-dock'
  panel.className='cyp-dialog'
  panel.setAttribute('aria-labelledby','cyp-title')
  document.body.append(edge)
  const responses=new Map()

  function save(){
    try{localStorage.setItem(key,JSON.stringify(options));local=true}catch{local=false}
  }
  function paintFrame(){
    const id=options.frame
    if(edge.dataset.frame===id)return
    edge.dataset.frame=id
    edge.hidden=id==='off'
    edge.innerHTML=edge.hidden?'':edging(id)
  }
  function paintState(){
    for(const root of [dock,panel]){
      if(!root.isConnected||root===panel&&!panel.open)continue
      const id=root===dock?current():picked
      if(!id)continue
      const present=id===current()
      const answer=responses.get(id)
      const status=root.querySelector('.cyp-status')
      const text=answer?.message||(present?caption(job,id):motto(id))
      if(status.textContent!==text){
        status.textContent=text
        status.title=text
      }
      const doing=present&&['running','planning','reviewing'].includes(job?.status)
      root.dataset.mood=doing?'busy':present&&job?.status==='accepted'?'done':'idle'
      root.toggleAttribute('data-paused',options.paused)
      const art=root.querySelector(`.cyp-portrait[data-kind="${id}"]`)
      prepareSmile(art)
      for(const item of root.querySelectorAll('.cyp-portrait')){
        const gain=item.querySelector('.cyp-gain')
        const reacting=item===art&&!!answer
        item.toggleAttribute('data-reaction',reacting)
        gain.hidden=!reacting
        if(reacting)gain.textContent='+'+answer.amount+' XP'
      }
      if(root===dock){
        root.querySelector('.cyp-id b').textContent='Lv. '+level(options.xp[id])
        const points=root.querySelector('.cyp-float-xp')
        points.textContent=(options.xp[id]%8)+' / 8'
        points.title=t('本级经验','Level XP')
        continue
      }
      for(const kind of kinds){
        const option=panel.querySelector(`[data-pal="choose-${kind}"]`)
        option.setAttribute('aria-pressed',String(kind===id))
        option.toggleAttribute('data-adopted',kind===options.active)
      }
      const adopted=id===options.active
      panel.querySelector('[data-pal="adopt"]').hidden=adopted
      panel.querySelector('[data-pal="pat"]').classList.toggle('cyp-primary',adopted)
      panel.querySelector('.cyp-gauge').innerHTML=meter(id,options.xp[id])
    }
  }
  // Store a fraction of the available travel, not the size of the user's screen.
  // Keeping the same DOM node during a drag preserves pointer capture and focus.
  const bound=n=>Math.max(0,Math.min(1,n))
  function travel(){
    return {x:Math.max(1,document.documentElement.clientWidth-dock.offsetWidth-16),
      y:Math.max(1,document.documentElement.clientHeight-dock.offsetHeight-16)}
  }
  const mobileDock=()=>!bar||getComputedStyle(bar).position==='fixed'||getComputedStyle(bar).display==='none'
  function position(){
    const mobile=dock.classList.contains('cyp-inline')
    const floating=!!options.floating&&!mobile
    dock.classList.toggle('cyp-floating',floating)
    const button=dock.querySelector('[data-pal="float"]')
    if(!button)return
    if(button.getAttribute('aria-pressed')!==String(floating)){
      button.setAttribute('aria-pressed',String(floating))
      button.innerHTML=icon(floating?'pin':'pop',16)
      button.title=floating?t('收回侧栏 · 方向键移动','Dock in sidebar · Use arrows to move'):t('悬浮放大 · 拖动也可以','Float and enlarge · Or drag the portrait')
      button.setAttribute('aria-label',button.title)
    }
    const tap=dock.querySelector('.cyp-tap')
    if(tap)tap.title=tap.getAttribute('aria-label')+(mobile?'':t(' · 按住拖动',' · Drag to move'))
    if(floating){
      const room=travel()
      dock.style.left=Math.round(8+options.floating.x*room.x)+'px'
      dock.style.top=Math.round(8+options.floating.y*room.y)+'px'
    }else{
      dock.style.removeProperty('left')
      dock.style.removeProperty('top')
    }
  }
  let drag=null,ignoreClick=false
  dock.addEventListener('pointerdown',event=>{
    ignoreClick=false
    const tap=event.target.closest('.cyp-tap')
    if(!tap||!event.isPrimary||event.button!==0||mobileDock())return
    const box=tap.getBoundingClientRect()
    drag={id:event.pointerId,from:options.floating,startX:event.clientX,startY:event.clientY,
      dx:(event.clientX-box.left)/box.width,dy:(event.clientY-box.top)/box.height}
    tap.setPointerCapture(event.pointerId)
  })
  dock.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId||mobileDock())return
    if(!drag.moved&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<6)return
    if(!drag.moved){
      drag.moved=true
      dock.classList.add('cyp-floating','cyp-dragging')
    }
    const room=travel(),size=dock.offsetWidth
    options.floating={x:bound((event.clientX-8-drag.dx*size)/room.x),y:bound((event.clientY-8-drag.dy*size)/room.y)}
    position()
  })
  function endDrag(event){
    if(!drag||drag.id!==event.pointerId)return
    if(drag.moved){
      ignoreClick=true
      if(event.type==='pointerup')save()
      else options.floating=drag.from
      dock.classList.remove('cyp-dragging')
      position()
    }
    drag=null
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])dock.addEventListener(type,endDrag)
  dock.addEventListener('click',event=>{
    if(ignoreClick&&event.detail>0){event.preventDefault();event.stopPropagation()}
    ignoreClick=false
  },true)
  dock.addEventListener('keydown',event=>{
    if(!dock.classList.contains('cyp-floating'))return
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key]
    if(event.key==='Escape')options.floating=null
    else if(Array.isArray(delta)){
      const room=travel(),step=event.shiftKey?48:12
      options.floating={x:bound(options.floating.x+step*delta[0]/room.x),y:bound(options.floating.y+step*delta[1]/room.y)}
    }else return
    event.stopPropagation()
    event.preventDefault()
    save()
    position()
  })
  function place(){
    if(!current()){dock.remove();return}
    const mobile=mobileDock()
    const parent=mobile?main:bar
    if(!parent)return
    const anchor=mobile?parent.querySelector('#top,#topbar')?.nextElementSibling:parent.querySelector('.side-footer,footer')
    if(anchor!==dock&&(dock.parentElement!==parent||dock.nextElementSibling!==anchor))parent.insertBefore(dock,anchor||null)
    dock.classList.toggle('cyp-inline',mobile)
    position()
  }
  function paintDock(){
    const id=current()
    if(id){
      dock.setAttribute('aria-label',t('工作伙伴','Companions'))
      dock.dataset.kind=id
      dock.toggleAttribute('data-small',options.collapsed)
      dock.innerHTML=dockContent(id,options)
    }
    place()
  }
  function refresh(){
    paintFrame()
    paintDock()
    if(panel.open)panel.innerHTML=chooser(options,local)
    paintState()
  }
  function earn(id,amount,pat=false){
    const old=options.xp[id]
    const xp=options.xp[id]=old+amount
    save()
    const message=level(xp)!==level(old)?t('升级啦！','Level up!'):
      pat?purr(id,xp):caption(job,id)
    clearTimeout(responses.get(id)?.timer)
    const timer=setTimeout(()=>{responses.delete(id);paintState()},1450)
    responses.set(id,{amount,timer,message})
    paintState()
  }
  function update(data){
    const previous=job
    const {id,status,mode,revision,tasks,lead}=data||{}
    job={id,status,mode,revision,lead,tasks:Array.isArray(tasks)?tasks.map(({id,status,owner,attempts})=>({id,status,owner,attempts})):[]}
    const pal=current()
    if(!pal)return
    const gained=rewards(previous,job,options.seen)
    if(gained)earn(pal,gained)
    else{
      if(previous?.id!==id||previous?.status!==status){
        clearTimeout(responses.get(pal)?.timer)
        responses.delete(pal)
      }
      paintState()
    }
  }
  function open(){
    if(panel.open)return
    picked=options.active||'dragon'
    panel.innerHTML=chooser(options,local)
    document.body.append(panel)
    panel.showModal()
    panel.scrollTop=0
    panel.querySelector('[data-pal="dismiss"]').focus({preventScroll:true})
    paintState()
  }
  function handle(event){
    const button=event.target.closest?.('[data-pal],[data-pets]')
    if(!button||button.disabled)return
    if(button.hasAttribute('data-pets')){open();return}
    if(!dock.contains(button)&&!panel.contains(button))return
    const action=button.dataset.pal
    if(action==='open'){open();return}
    if(action==='dismiss'){panel.close();return}
    if(action==='pat'){earn(panel.contains(button)?picked:current(),1,true);return}
    if(action==='float'){
      options.floating=options.floating?null:{x:0,y:.71}
      save()
      position()
      return
    }
    if(action.startsWith('choose-')){
      const next=action.slice(7)
      if(!kinds.includes(next))return
      if(next===picked&&event.target.closest('.cyp-portrait')){earn(picked,1,true);return}
      picked=next
      paintState()
      return
    }
    if(action==='adopt'){
      options.active=picked
      options.frame=picked
      options.collapsed=false
      options.hidden=false
    }else if(action==='disable'){
      options.active=null
      options.frame='off'
      options.floating=null
      options.hidden=true
      panel.close()
    }else if(action==='pause')options.paused=!options.paused
    else if(action==='collapse')options.collapsed=!options.collapsed
    else if(action.startsWith('frame-')&&frames.includes(action.slice(6)))options.frame=action.slice(6)
    else return
    save()
    if(['adopt','disable','collapse'].includes(action))paintDock()
    paintFrame()
    if(panel.open){
      for(const swatch of panel.querySelectorAll('.cyp-swatch'))swatch.setAttribute('aria-pressed',String(swatch.dataset.pal==='frame-'+options.frame))
      const pause=panel.querySelector('[data-pal="pause"]')
      pause.title=options.paused?t('恢复动画','Resume motion'):t('暂停动画','Pause motion')
      pause.setAttribute('aria-label',pause.title)
      pause.innerHTML=icon(options.paused?'play':'pause',16)
      if(action==='adopt')panel.querySelector('[data-pal="pat"]').focus({preventScroll:true})
    }
    paintState()
    if(action==='collapse')dock.querySelector('[data-pal="collapse"]').focus({preventScroll:true})
  }

  panel.addEventListener('keydown',event=>event.stopPropagation())
  panel.addEventListener('click',event=>{
    if(event.target!==panel)return
    const {left,top,right,bottom}=panel.getBoundingClientRect()
    if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)panel.close()
  })
  panel.addEventListener('close',()=>{
    if(panel.open)return
    panel.remove()
    panel.replaceChildren()
  })
  const hooks=new AbortController()
  const listen={signal:hooks.signal}
  document.addEventListener('click',handle,listen)
  window.addEventListener('resize',place,listen)
  window.addEventListener('storage',event=>{
    if(event.key!==key&&event.key!==null)return
    options=preferences().options
    refresh()
  },listen)
  const observer=new MutationObserver(mutations=>{
    if(mutations.some(record=>record.type==='attributes'&&record.oldValue!==document.documentElement.lang))refresh()
    else if(current()&&!dock.isConnected){drag=null;dock.classList.remove('cyp-dragging');place();paintState()}
  })
  if(bar)observer.observe(bar,{childList:true})
  observer.observe(document.documentElement,{attributes:true,attributeOldValue:true,attributeFilter:['lang']})
  refresh()
  instance={update,destroy(){
    for(const response of responses.values())clearTimeout(response.timer)
    hooks.abort()
    observer.disconnect()
    if(panel.open)panel.close()
    edge.remove()
    panel.remove()
    dock.remove()
    instance=null
  }}
  return instance
}
