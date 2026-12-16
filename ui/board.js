import {referenceReport} from './acceptance.js'
import {$,t,escape as e,button,primary,tool,icon} from './studio-view.js'

export const agentName=id=>id==='codex'?'Codex':id==='zcode'?'ZCode':id==='lead'?t('主控','Lead'):t('副手','Deputy')
const jobAgent=(job,id)=>job.authority==='session'&&id===job.lead?agentName(job.originAgent):job.routes?.[id]?.model??agentName(id)
const labels={
  preview:['演练预览','Preview'],draft:['待派发','Draft'],queued:['排队中','Queued'],planning:['拆解中','Planning'],
  decision:['待原会话复核','Session review'],awaiting:['待确认分工','Plan review'],running:['执行中','Running'],reviewing:['复核中','Reviewing'],
  ready:['待验收','Ready'],accepted:['已验收','Accepted'],changes:['需修改','Changes needed'],
  cancelled:['已取消','Cancelled'],interrupted:['已中断','Interrupted'],failed:['失败','Failed'],
  pending:['待执行','Pending'],blocked:['已阻塞','Blocked'],done:['已完成','Done'],waiting:['等待依赖','Waiting'],
}
export const running=s=>['queued','planning','running','reviewing'].includes(s)
export const statusName=s=>labels[s]?t(...labels[s]):s
export const statusTag=s=>`<span class="status ${e(s)}"><i></i>${e(statusName(s))}</span>`
export function badge(id,size='') {
  if(id==='lead'||id==='deputy')return `<span aria-hidden="true" class="agent ${id==='lead'?'codex':'zcode'} ${size}">${icon(id==='lead'?'decision':'terminal',size==='sm'?15:18)}</span>`
  return `<span aria-hidden="true" class="agent ${id} ${size}">${id==='codex'?icon('terminal',size==='sm'?15:20):
  '<svg aria-hidden="true" width="18" height="18" fill="none" viewBox="0 0 24 24"><path d="M4 5h16l-6 7H9l6-5H4Zm16 14H4l6-7h5l-6 5h11Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/></svg>'}</span>`
}
export const nameTag=id=>`<span class="agent-name">${badge(id,'sm')}${agentName(id)}</span>`
const units=(n,zh,en)=>t(n+zh,n+' '+en+(n===1?'':'s'))
const taskNames={search:'Command search',keys:'Keyboard & IME',verify:'Regression tests'}
export const taskTitle=(j,item)=>j.mode==='demo'?t(item.title,taskNames[item.id]):item.title
export const titleFor=j=>j.mode==='demo'?t(j.title,'Command palette · Quick search'):j.title
const cardButton=(action,label,symbol)=>button(action,label,{symbol})
const group=(...actions)=>'<div class="row-actions">'+actions.join('')+'</div>'
const onPhone=()=>matchMedia('(max-width: 730px)').matches

export function nav(state,job,dark){
  const buttonNew=primary('new',t('新建工程','New project'),'plus')
  $('#sidebar').innerHTML=`<div class="brand"><a href="/"><img src="/mark.svg" alt="">CoYde</a>
    ${tool('sidebar',t('关闭侧栏','Close menu'),'close')}</div>
    <div class="side-main">${buttonNew}
      <nav>
        ${button('board',t('调度台','Dispatch'),{symbol:'branch',className:'nav active'})}
        <a class="nav" href="/studio.html">${icon('chat')}${t('会话与交接','Sessions & handoff')}</a>
        <a class="nav" href="/case.html">${icon('progress')}${t('联调实录','Field test')}</a>
        <button class="nav" data-pets>${icon('goal',17)}${t('工作伙伴','Companions')}</button>
        ${button('connections',t('连接管理','Connections'),{symbol:'link',className:'nav'})}
      </nav>
    </div>
    <div class="side-label">${t('最近工程','Recent projects')}${tool('search',t('搜索工程','Find a project'),'search')}</div>
    <div id="projects"></div>
    <div class="side-footer"><div class="side-label">${state.direct.routes?t('API 主副模型','API models'):t('本机执行端','Local CLIs')}${tool('refresh',t('刷新状态','Refresh status'),'clock')}</div>
    ${state.direct.routes?['lead','deputy'].map(id=>`<button data-do="connections" class="endpoint model-endpoint" title="${e(state.direct.routes[id].model)}">${badge(id,'sm')}<span>${e(state.direct.routes[id].model)}</span><small>${agentName(id)}</small></button>`).join(''):['codex','zcode'].map(id=>`<button data-do="connections" class="endpoint">${badge(id,'sm')}${agentName(id)}
      <small class="${state.agents[id].available?'available':''}">${state.agents[id].available?t('已检测','Detected'):t('未接入','Offline')}</small></button>`).join('')}
    <div class="bottom-bar"><a href="/about.html">${icon('info',15)}${t('关于 CoYde','About CoYde')}</a><span>v0.1.2</span></div></div>`
  $('#top').innerHTML=`<div class="breadcrumb">${tool('sidebar',t('菜单','Menu'),'panel')}
    <span>${icon('folder')}${t('工作区','Workspace')}</span>${icon('right',13)}<strong>${t('Agent 调度台','Agent dispatch')}</strong></div>
    <div class="tools"><span class="local-state">${icon('shield',15)}${t('本地工作区','Local workspace')}</span>
    ${button('language',t('EN','中文'),{symbol:'globe',className:'lang'})}
    ${tool('theme',dark?t('浅色','Light'):t('深色','Dark'),dark?'sun':'moon', '',18)}
    <div class="mobile-create">${tool('new',t('新建工程','New project'),'plus')}</div></div>`
  projects(state,job)
}
export function projectLinks(state,job,query=''){
  const filtered=state.jobs.filter(j=>titleFor(j).toLowerCase().includes(query.toLowerCase()))
  return filtered.map(j=>`<button class="job ${j.id===job.id?'selected':''}" data-do="project" data-id="${e(j.id)}">
    <i class="point ${e(j.status)}"></i><span>${e(titleFor(j))}</span>${j.mode==='demo'?'<b>'+t('演练','Demo')+'</b>':''}</button>`).join('')
}
export function projects(state,job){
  $('#projects').innerHTML=`<button data-do="sample" class="job sample ${job.id==='sample'?'selected':''}">${icon('command',16)}
    <span>${t('内置演练','Walkthrough')}</span>${icon('right',13)}</button>`+projectLinks(state,job)
}

function commands(job,state){
  const s=job.status
  const btn=(key,label,ic,main=false)=>main?primary(key,label,ic):cardButton(key,label,ic)
  const out=[]
  if(job.previous && !running(s) && s!=='accepted')out.push(btn('restore',t('恢复上一版','Restore previous'),'clock'))
  if(s==='preview'){
    const keys=state.direct.enabled&&!state.direct.routes
    out.push(btn('runDemo',t('运行演练','Run walkthrough'),'next',!keys))
    if(keys)out.push(btn('keys',t('填 API Key 开工','Use an API key'),'decision',true))
    else if(state.direct.routes)out.push(btn('new',t('用已配模型开工','New API project'),'plus'))
  }
  if(s==='draft')out.push(btn('duplicate',t('编辑副本','Edit a copy'),'pen'),btn('start',t('预览派发','Review dispatch'),'next',true))
  if(running(s)||s==='awaiting')out.push(btn('cancelJob',t('取消任务','Cancel job'),'close'))
  if(s==='decision')out.push(btn('download',t('下载未复核文件','Download unreviewed files'),'import'),
    btn('localReview',t('改用独立复核','Switch to model review'),'eye'))
  if(s==='awaiting')out.push(btn('plan',t('确认分工','Review plan'),'branch',true))
  if(['failed','interrupted'].includes(s))out.push(btn('retry',t('重试未完成项','Retry unfinished'),'next',true))
  if(['ready','changes','accepted'].includes(s))out.push(btn('download',t('下载工程','Download ZIP'),'import',s==='accepted'))
  if(['cancelled','failed','interrupted'].includes(s)&&job.tasks.length&&job.tasks.every(t=>t.status==='done')){
    out.push(btn('download',t('下载未复核文件','Download unreviewed files'),'import'))
  }
  if(s==='ready')out.push(job.requireVerification&&job.verification?.outcome!=='pass'?
    btn('tests',t('录入测试结果','Record tests'),'check',true):btn('accept',t('确认验收','Accept results'),'check',true))
  if(s==='changes'&&job.comparison?.outcome!=='fail'&&job.verification?.outcome==='pass')out.push(btn('recheck',t('带测试记录复核','Recheck with evidence'),'eye',true))
  else if(s==='changes')out.push(job.verification?.outcome==='fail'?
    btn('useFailure',t('退回失败项','Fix failed test'),'pen',true):btn('review',t('查看修改意见','Review issues'),'eye',true))
  if(s==='cancelled')out.push(job.mode==='demo'?btn('runDemo',t('再跑一次','Run again'),'next',true):btn('duplicate',t('复制工程','Duplicate'),'copy',true))
  return group(...out)
}
export function summary(job,state){
  const demo=job.mode==='demo'
  const brief=demo?t(job.brief,'Add Ctrl+K / ⌘K quick search to the command palette without interrupting IME composition. Ship pure functions and regression tests.'):job.brief
  $('#project').innerHTML=`<div class="summary" data-status="${job.status}">
    <div class="project-name"><div class="project-line"><span class="mono">${demo?'DEMO / 01':'PRJ / '+e(job.id.slice(0,6).toUpperCase())}</span>
      ${statusTag(job.status)}<span class="subtle">${demo?t('固定示例 · 不调用模型','Scripted example · No inference'):job.mode==='api'?t('API 直连','Direct API'):t('原生 CLI','Native CLI')}</span></div>
      <h1>${e(titleFor(job))}</h1>
    </div>${commands(job,state)}</div>
    <div class="brief"><span>${e(brief)}</span>${button('spec',t('详情','Details'),{className:'link'})}</div>
    ${job.authority==='session'?`<div class="authority">${icon('chat')}${e(agentName(job.originAgent))} · ${job.status==='decision'?t('副手已经交付，回到发起派工的会话检查文件并提交复核意见。','Work delivered. Return to the originating session to inspect files and decide.'):t('原会话负责决策与复核，工作台只调用副手。','The original session decides and reviews. CoYde calls only the deputy.')}</div>`:''}
    ${job.comparison?referenceReport(job):''}
    ${job.error?'<div class="problem">'+icon('blocker')+e(job.error)+'</div>':''}`
}

function layers(job) {
  const levels=new Map()
  function level(task) {
    if(!levels.has(task.id)) levels.set(task.id,1+Math.max(0,...task.after.map(id=>level(job.tasks.find(t=>t.id===id)))))
    return levels.get(task.id)
  }
  job.tasks.forEach(level)
  const max=Math.max(0,...levels.values())
  const started=!['preview','draft','queued','planning'].includes(job.status)
  const first=job.status==='planning'?'running':job.status==='failed'&&!job.tasks.length?'failed':
    (started&&job.tasks.length?'done':job.status==='cancelled'?'cancelled':'pending')
  const last=job.status==='reviewing'?'running':job.review?(job.status==='changes'?'changes':'done'):
    job.status==='failed'&&job.tasks.length&&job.tasks.every(t=>t.status==='done')?'failed':'pending'
  const cols=[[{key:'lead',role:'spec',id:'',owner:job.lead,title:job.authority==='session'?t('原会话派工','Delegated'):job.manual?t('手动分工','Manual plan'):t('拆解任务','Plan work'),status:first,prev:[]}]]
  for(let i=1;i<=max;i++){
    cols.push(job.tasks.filter(t=>levels.get(t.id)===i).map(t=>({key:'task-'+t.id,role:'task',id:t.id,owner:t.owner,
      title:taskTitle(job,t),status:t.status,prev:t.after.length?t.after.map(id=>'task-'+id):['lead']})))
  }
  const leaf=job.tasks.filter(t=>!job.tasks.some(n=>n.after.includes(t.id)))
  cols.push([{key:'review',id:'',role:'review',owner:job.lead,title:t('汇总复核','Review results'),status:last,
    prev:leaf.length?leaf.map(t=>'task-'+t.id):['lead']}])
  return cols
}

export function graph(job,parallel){
  const cols=layers(job)
  const count=job.tasks.filter(t=>t.status==='done').length
  const pair=job.strategy==='pair'
  const roles=pair?t('一主一副 · 逐项执行','Pair · One at a time'):t('并发上限 ','Parallel limit ')+parallel
  const use=job.authority==='session'?t('原会话 · 副手 '+job.meter.deputy.calls+' 次','Session · Deputy '+job.meter.deputy.calls):job.meter&&job.mode!=='demo'?t('主控 '+job.meter.lead.calls+' 次 · '+(pair?'副手 ':'执行 ')+job.meter.deputy.calls+' 次','Lead '+job.meter.lead.calls+' · Work '+job.meter.deputy.calls):roles
  $('#graphTitle').innerHTML=`<h2>${icon('branch',18)}${t('任务流','Workflow')}</h2>
    <div class="graph-meta"><span title="${e(roles)}">${use}</span><b></b><span>${count} / ${job.tasks.length} ${t('完成','done')}</span>
    ${tool('expand',t('展开任务流','Expand workflow'),'frame')}</div>`
  const g=$('#graph')
  const scroll=$('#surface').scrollLeft
  g.innerHTML='<svg id="links" aria-hidden="true"></svg>'+cols.map((col,i)=>{
    const label=i===0?t('主控','Lead'):i===cols.length-1?t('复核','Review'):pair?t('副手执行','Deputy'):col.length>1?t('并行执行','Parallel work'):t('执行','Execution')
    return `<div class="layer"><div class="layer-title"><span>${String(i+1).padStart(2,'0')}</span> ${label}</div>
      <div class="node-stack">${col.map(n=>`<button class="node ${e(n.status)}" id="node-${e(n.key)}" data-do="${n.role}" data-id="${e(n.id)}" data-prev="${e(n.prev.join(','))}">
        <span class="node-top">${badge(n.owner)}<span class="node-agent" title="${e(jobAgent(job,n.owner))}">${e(jobAgent(job,n.owner))}</span>${n.status==='done'?icon('check',16):'<i class="point '+e(n.status)+'"></i>'}</span>
        <span class="node-name">${e(n.title)}</span></button>`).join('')}</div></div>`
  }).join('')
  g.classList.toggle('stacked',Math.max(...cols.map(col=>col.length))>2)
  $('#surface').scrollLeft=scroll
  drawEdges()
}
export function drawEdges(){
  const svg=$('#links')
  if(!svg)return
  const graph=$('#graph').getBoundingClientRect()
  const vertical=onPhone()
  svg.setAttribute('viewBox','0 0 '+graph.width+' '+graph.height)
  let paths=''
  for(const node of document.querySelectorAll('#graph .node')){
    for(const id of node.dataset.prev.split(',').filter(Boolean)){
      const prev=document.getElementById('node-'+id)
      const a=prev.getBoundingClientRect(),b=node.getBoundingClientRect()
      const x1=(vertical?a.left+a.width/2:a.right)-graph.left
      const y1=(vertical?a.bottom:a.top+a.height/2)-graph.top
      const x2=(vertical?b.left+b.width/2:b.left)-graph.left
      const y2=(vertical?b.top:b.top+b.height/2)-graph.top
      const dx=(x2-x1)/2,dy=(y2-y1)/2
      const d=vertical?`M${x1} ${y1}C${x1} ${y1+dy} ${x2} ${y2-dy} ${x2} ${y2}`:
        `M${x1} ${y1}C${x1+dx} ${y1} ${x2-dx} ${y2} ${x2} ${y2}`
      const kind=node.classList.contains('running')?'active':prev.classList.contains('done')?'passed':''
      paths+=`<g class="${kind}"><path d="${d}"/><circle cx="${x1}" cy="${y1}" r="3"/><circle cx="${x2}" cy="${y2}" r="3"/></g>`
    }
  }
  svg.innerHTML=paths
}

export const filesOf=job=>job.tasks.flatMap(t=>(t.output?.files||[]).map(f=>({...f,task:t})))
export function reviewHTML(job){
  if(!job.review)return `<div class="placeholder">${icon('shield',24)}${t('子任务交付后，由主控检查所有结果','The lead will review all outputs when the tasks finish.')}</div>`
  const r=job.review
  const test=job.verification
  const verification=job.mode==='demo'?'':`<div class="test-record">
    <h3>${t('独立测试','Independent tests')}</h3>
    ${test?`<small>${test.outcome==='pass'?t('已记录通过','Passing record'):t('已记录失败','Failing record')} · SHA-256 ${e(test.digest.slice(0,12))}</small>
      <p>${e(test.summary)}</p>`:`<p>${t('尚未录入测试记录','No test record yet')}</p>`}
    ${job.status!=='accepted'?button('tests',t('录入测试结果','Record test results'),{symbol:'check'}):''}
    ${test?.outcome==='fail'?button('useFailure',t('按失败记录返工','Review rework request'),{symbol:'pen'}):''}</div>`
  return `<div class="review-note">${statusTag(r.verdict==='pass'?'done':'changes')}
    <p>${e(r.summary)}</p>${r.issues.map(issue=>'<p>· '+e(issue)+'</p>').join('')}
    ${job.previousReview?'<details><summary>'+t('上次复核','Previous review')+'</summary><p>'+e(job.previousReview.summary)+'</p></details>':''}
    ${r.rework?'<p>'+e(r.rework.taskId)+' · '+e(r.rework.feedback)+'</p>'+button('useSuggestion',t('按建议返工','Review proposed rework'),{symbol:'pen',className:'link'}):''}
    <small>${t('静态复核 · 请在本机独立测试后验收','Static review · Verify the files independently before accepting.')}</small>${referenceReport(job)}${verification}</div>`
}

export function details(job,tab) {
  const files=filesOf(job)
  const tabs=[['tasks',t('子任务','Tasks'),job.tasks.length],['files',t('交付文件','Files'),files.length],['reviewTab',t('复核与测试','Review & tests'),null]]
  $('#tabs').innerHTML=tabs.map(([k,label,n])=>`<button data-do="${k}" class="tab ${tab===k?'active':''}">${label}${n===null?'':'<b>'+n+'</b>'}</button>`).join('')
  const body=$('#detailBody')
  if(tab==='reviewTab'){body.innerHTML=reviewHTML(job);return}
  if(tab==='files'){
    body.innerHTML=files.map((f,i)=>`<button class="file-row" data-do="file" data-id="${i}">${icon('file')}<strong>${e(f.path)}</strong>
      <small>${units(f.content.length,' 字符','char')}</small>${nameTag(f.task.owner)}${icon('right',14)}</button>`).join('')||
      `<div class="placeholder">${icon('folder',24)}${t('子任务交付的文件会出现在这里','Task files will appear here as they arrive.')}</div>`
    return
  }
  body.innerHTML=job.tasks.length?`<div class="task-head"><span>${t('任务','Task')}</span><span>${t('执行端','Agent')}</span><span>${t('依赖','Depends on')}</span><span>${t('状态','Status')}</span></div>`+
    job.tasks.map((item,i)=>`<button data-do="task" data-id="${e(item.id)}" class="task-row">
      <span class="task-title"><small>${String(i+1).padStart(2,'0')}</small>${e(taskTitle(job,item))}</span>${nameTag(item.owner)}
      <span class="dependency">${item.after.length?item.after.map(id=>'#'+String(job.tasks.findIndex(s=>s.id===id)+1).padStart(2,'0')).join(' '):'—'}</span>
      ${statusTag(item.status==='pending'&&item.after.length?'waiting':item.status)}
      ${icon('right',14)}</button>`).join(''):
    `<div class="placeholder">${icon('branch',24)}${t('主控拆解后，子任务会列在这里','Subtasks will appear after planning.')}</div>`
}

const eventNames={
  decision:['等待原会话复核','Awaiting originating session'],delegated:['原会话直接派单','Assignment from session'],
  'local-review':['操作者改用独立复核','Operator switched to model review'],
  recheck:['仅重做带测试记录的复核','Rechecking with test evidence'],
  reordered:['已在本机整理原交付，仅请主控复核','Reused delivered rows for lead review only'],
  'tests-pass':['已记录测试通过','Passing tests recorded'],'tests-fail':['已记录测试失败','Failing tests recorded'],
  created:['创建工程','Created project'],queued:['进入队列','Queued project'],'plan-start':['开始拆解任务','Planning started'],
  awaiting:['等待确认分工','Waiting for approval'],approved:['已确认分工','Approved plan'],dispatch:['开始派发子任务','Dispatched tasks'],
  'task-start':['开始执行','Started'],'task-done':['已交付','Delivered'],'task-failed':['执行失败','Failed'],
  'review-start':['汇总各端产物','Review started'],review:['复核结束','Review finished'],accepted:['已确认验收','Accepted delivery'],
  'format-recovered':['读取完整 JSON，忽略末尾多余的右括号','Read a complete object, ignoring one extra closing brace'],
  cancelled:['调度已取消','Cancelled dispatch'],failed:['工程暂停','Project paused'],retry:['重试未完成项','Retrying unfinished work'],
  rework:['已发起返工','Rework requested'],'lead-rework':['主控退回','Lead requested changes to'],restored:['已恢复上一版','Restored previous results'],interrupted:['服务中断','Interrupted']
}
export function eventText(job,ev) {
  const who=ev.agent?agentName(ev.agent)+' · ':''
  const item=job.tasks.find(t=>t.id===ev.taskId)
  return who+t(...(eventNames[ev.kind]||[ev.kind,ev.kind]))+(item?' '+taskTitle(job,item):'')
}
export const time=at=>new Date(at).toTimeString().slice(0,8)
export function events(job){
  $('#eventTitle').innerHTML='<h2>'+icon('clock',17)+t('调度记录','Activity')+'</h2>'+(job.events.length?button('activity',t('全部','View all'),{className:'link'}):'')
  if(!job.events.length) {
    $('#events').innerHTML=`<div class="walkthrough">
      <h3>${t('一个主控，一个副手','One lead, one deputy')}</h3>
      <p>${t('把决策和复核留给强模型。便宜的副手按分工写搜索、快捷键和测试，做完交回主控。','Save the strong model for planning and review. A lower-cost deputy builds search, shortcuts and tests, then returns them to the lead.')}</p>
      <small>${icon('shield',15)}${t('本机脚本演练 · 不消耗模型额度','Local script · No model quota')}</small></div>`
    return
  }
  $('#events').innerHTML=`<ol class="timeline">${job.events.slice(-5).reverse().map(ev=>
    `<li><span>${e(eventText(job,ev))}</span><time>${time(ev.at)}</time></li>`).join('')}</ol>`
}
