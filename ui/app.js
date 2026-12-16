import {chooseReference,clearReference,getReference,selectProject,openDifferences,reworkNote,previewReorder,confirmedOrder} from './acceptance.js'
import {$,dialog,t,toggleLanguage,language,api,close,toast,fail} from './studio-view.js'
import {initCompanions} from './companions.js'
import {keySetup,saveCredentials} from './direct.js'
import {nav,projects,summary,graph,drawEdges,events,details,filesOf,running} from './board.js'
import {createForm,chooseLead,loadSourceFiles,draftData,editPlan,addTask,readPlan,spec,inspectTask,
  fileView,actionDialog,review,historyLog,search,connections,connectionSetup,testRecord,paintCost} from './forms.js'

const call=(op,params={})=>api('bridge',{op,...params})
const body=document.body
const pets=initCompanions()
const activeKey='coyde.project.v1'
const themeKey='coyde.studio.theme'
body.classList.toggle('dark',localStorage.getItem(themeKey)==='dark')
let state,job,busy=false,tab='tasks',serial=0,netError=false,timer
const ref=()=>({id:job.id,revision:job.revision})
function render(all=false){
  document.documentElement.lang=language()==='en'?'en':'zh-CN'
  document.title='CoYde · '+t('Agent 调度台','Agent dispatch')
  if(all)nav(state,job,body.classList.contains('dark'))
  else projects(state,job)
  summary(job,state)
  graph(job,state.parallel)
  details(job,tab)
  events(job,state)
  pets.update({id:job.id,status:job.status,mode:job.mode,revision:job.revision,lead:job.lead,
    tasks:job.tasks.map(({id,status,owner,attempts})=>({id,status,owner,attempts}))})
}
function schedule(){
  clearTimeout(timer)
  const fast=running(job?.status)||state?.jobs.some(j=>running(j.status))
  timer=setTimeout(poll,fast?360:4000)
}
async function poll(){
  if(busy||dialog.open){schedule();return}
  const token=++serial
  try {
    const next=await call('status')
    if(token!==serial||busy||dialog.open)return
    const active=next.jobs.find(x=>x.id===job?.id)
    const refresh=active&&active.revision!==job.revision
    const updated=refresh?await call('get',{id:active.id}):null
    if(token!==serial||busy||dialog.open)return
    if(!job){await load();return}
    const changed=JSON.stringify(state)!==JSON.stringify(next)
    const changesToKeys=JSON.stringify(state.direct)!==JSON.stringify(next.direct)
    state=next
    if(updated||changesToKeys){if(updated)job=updated;render(changesToKeys)}
    else if(changed)projects(state,job)
    if(netError){netError=false;body.classList.remove('disconnected');render(true)}
  } catch {
    if(!netError){netError=true;body.classList.add('disconnected');toast(t('工作台连接中断，正在重连','Connection lost. Reconnecting…'))}
  } finally {schedule()}
}
async function load(id,select=true){
  serial++
  state=await call('status')
  const saved=id||sessionStorage.getItem(activeKey)
  const resolved=saved==='sample'||state.jobs.some(j=>j.id===saved)?saved:(state.jobs[0]?.id||'sample')
  job=resolved==='sample'?await call('example'):await call('get',{id:resolved})
  selectProject(job.id)
  sessionStorage.setItem(activeKey,job.id)
  if(select){
    tab='tasks'
    $('main').scrollTop=0
    $('#surface').scrollLeft=0
  }
  render(true)
  schedule()
}
async function apply(op,data={}){
  const updated=await call(op,{...ref(),...data})
  close(true)
  tab='tasks'
  await load(updated.id,false)
}
async function download(taskId){
  const data=await call('bundle',{...ref(),taskId})
  const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0))
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}))
  const a=document.createElement('a')
  a.href=url
  a.download=data.name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
async function action(name,id,button){
  if(name==='sidebar'){body.classList.toggle('show-menu');return}
  body.classList.remove('show-menu')
  switch(name) {
    case 'board': $('main').scrollTop=0; break
    case 'new': createForm(state);break
    case 'duplicate':createForm(state,{copy:job});break
    case 'lead-zcode':case 'lead-codex':chooseLead(name.slice(5));break
    case 'clearReference':clearReference();break
    case 'showDiff':openDifferences(job);break
    case 'previewReorder':previewReorder(job);break
    case 'confirmReorder':await apply('reorder',{order:confirmedOrder(job),confirm:true});break
    case 'draftFeedback':{
      const note=reworkNote(job)
      actionDialog('rework',job.comparison.taskId,job)
      $('#feedback').value=note
      $('#feedback').focus()
      break
    }
    case 'addTask':addTask();break
    case 'removeTask':button.closest('.plan-row').remove();if($('#budgetNote'))paintCost();break
    case 'saveDraft':{
      const original=$('#checkFile')?.files[0]
      const data={...draftData(),reference:await getReference()}
      if(data.mode==='api'&&$('#keyEditor'))await saveCredentials(state)
      const saved=await call('create',data)
      selectProject(saved.id,original)
      close(true)
      await load(saved.id)
      break
    }
    case 'project':close(true);await load(id);break
    case 'refresh':await load(job.id,false);toast(t('已刷新','Refreshed'));break
    case 'sample':await load('sample');break
    case 'runDemo':{
      const draft=await call('create',{mode:'demo'})
      await call('start',{id:draft.id,revision:draft.revision})
      await load(draft.id)
      break
    }
    case 'spec':case 'start':spec(job,state,name==='start');break
    case 'confirmStart':await apply('start',{confirm:true});break
    case 'plan':editPlan(job);break
    case 'approvePlan':await apply('approve',{tasks:readPlan(),confirm:true});break
    case 'task':inspectTask(job,id);break
    case 'file':fileView(job,Number(id));break
    case 'copyFile':await navigator.clipboard.writeText(filesOf(job)[Number(id)].content);button.textContent=t('已复制','Copied');break
    case 'review':review(job);break
    case 'tests':testRecord(job);break
    case 'saveTests':await apply('verify',{outcome:$('#outcome').value,taskId:$('#failureTask').value,summary:$('#testSummary').value});break
    case 'useFailure':
      actionDialog('rework',job.verification.taskId,job)
      $('#feedback').value=job.verification.summary
      break
    case 'useSuggestion':
      actionDialog('rework',job.review.rework.taskId,job)
      $('#feedback').value=job.review.rework.feedback
      break
    case 'activity':historyLog(job);break
    case 'localReview':case 'cancelJob':case 'rework':case 'retry':case 'restore':case 'recheck':actionDialog(name,id,job);break
    case 'confirmLocalReview':await apply('localReview',{confirm:true});break
    case 'confirmRecheck':await apply('recheck',{confirm:true});break
    case 'confirmCancel':await apply('cancel');break
    case 'confirmRework':await apply('rework',{taskId:id,feedback:$('#feedback').value,confirm:true});break
    case 'confirmRetry':await apply('retry',{confirm:true});break
    case 'confirmRestore':await apply('restore');break
    case 'accept':await apply('accept');break
    case 'tasks':case 'files':case 'reviewTab':tab=name;details(job,tab);break
    case 'download':await download();break
    case 'downloadTask':await download(id);break
    case 'connections':connections(state);break
    case 'keys':keySetup(state);break
    case 'saveKeys':
      await saveCredentials(state)
      render(true)
      createForm(state)
      break
    case 'clearKeys':
      state.direct=await api('providers',{op:'clear'})
      render(true)
      keySetup(state)
      toast(t('已清除本次服务中的 Key','Keys cleared from this process'))
      break
    case 'configure':{
      const [draft,execute,session]=await Promise.all([api('connect'),api('connect',{allowRun:true}),api('connect',{allowRun:true,session:true})])
      connectionSetup({draft,execute,session})
      break
    }
    case 'copyExample':case 'copyConfig':{
      const source=$(name==='copyConfig'?'#snippet':'#askAgent')
      try{
        await navigator.clipboard.writeText(source.textContent)
        button.querySelector('span').textContent=t('已复制','Copied')
      }catch{
        const selection=window.getSelection()
        const range=document.createRange()
        range.selectNodeContents(source)
        selection.removeAllRanges()
        selection.addRange(range)
        throw new Error(t('已选中文字，请手动复制','Text selected. Copy it manually.'))
      }
      break
    }
    case 'language':toggleLanguage();render(true);break
    case 'theme':body.classList.toggle('dark');localStorage.setItem(themeKey,body.classList.contains('dark')?'dark':'light');render(true);break
    case 'search':search(state,job);break
    case 'expand':body.classList.toggle('full-graph');requestAnimationFrame(drawEdges);break
    case 'close':close();break
  }
}
async function run(fn) {
  if(busy)return
  busy=true
  serial++
  try{await fn()}
  catch(err){fail(err)}
  finally{busy=false;schedule()}
}
document.addEventListener('click',evt=>{
  const btn=evt.target.closest('[data-do]')
  if(btn&&!btn.disabled)void run(()=>action(btn.dataset.do,btn.dataset.id,btn))
})
document.addEventListener('change',evt=>{
  if(evt.target.id==='autoRework')$('#extraCost').hidden=!evt.target.checked
  if(evt.target.id==='manual'){
    $('#manualRows').hidden=!evt.target.checked
    $('#gate').hidden=evt.target.checked
    if(evt.target.checked&&!$('.plan-row'))addTask()
  }
  if($('#budgetNote')&&['autoRework','manual'].includes(evt.target.id))paintCost()
  if(evt.target.id==='checkFile')void run(()=>chooseReference())
  if(evt.target.id==='sourceFile'){
    const files=[...evt.target.files]
    evt.target.value=''
    void run(()=>loadSourceFiles(files))
  }
})
document.addEventListener('keydown',evt=>{
  if(evt.isComposing||dialog.open||!job)return
  if(evt.key==='Escape')body.classList.remove('full-graph','show-menu')
  if((evt.ctrlKey||evt.metaKey)&&evt.key.toLowerCase()==='k'){evt.preventDefault();search(state,job)}
  if(evt.altKey&&evt.code==='KeyN'){evt.preventDefault();createForm(state)}
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll()})
new ResizeObserver(drawEdges).observe($('#graph'))
window.addEventListener('resize',drawEdges)

await run(async()=>{
  await load(location.hash==='#sample'?'sample':undefined)
  if(location.hash==='#sample')history.replaceState(null,'',location.pathname)
  if(location.hash==='#partners'){
    history.replaceState(null,'',location.pathname)
    $('[data-pets]').click()
  }
  if(location.hash==='#dispatch'){
    const context=sessionStorage.getItem('coyde.dispatch.v1')
    if(context){
      createForm(state,{context})
      sessionStorage.removeItem('coyde.dispatch.v1')
    }
    history.replaceState(null,'',location.pathname)
  }
})
