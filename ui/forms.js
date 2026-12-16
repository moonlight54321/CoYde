import {referenceOptions,referenceReport} from './acceptance.js'
import {$,t,escape as e,button,primary,tool,icon,actions,cancel,hint,modal,dialog,toast} from './studio-view.js'
import {agentName,badge,nameTag,statusTag,filesOf,taskTitle,titleFor,reviewHTML,eventText,time,projectLinks} from './board.js'
import {redact} from '/handoff.mjs'

import {bindCredentials,connectionCard,credentialFields,meterDetails,routePair,wipeFields} from './direct.js'

let lead='codex',allowed=['zcode']
const field=(id,title,html)=>`<label class="field" for="${id}">${title}</label>${html}`
const notice=txt=>`<div class="notice">${icon('shield',17)}<span>${txt}</span></div>`
const missing=(state,id)=>state.agents[id]?.available?'':t('未接入','Not detected')
const checkbox=(id,label,checked=true)=>`<label class="check"><input type="checkbox" id="${id}" ${checked?'checked':''}><span>${label}</span></label>`
const agents=['codex','zcode']
const profileHint=state=>state.agents.codex.globalInstructions?notice(t('检测到 Codex 全局指令，CLI 可能将其附加到请求。需要独立环境时，可用 COYDE_CODEX_HOME 指定已登录的干净目录。','Global Codex instructions detected. The CLI may attach them. For isolation, set COYDE_CODEX_HOME to a separate signed-in profile.')):''
const workerOptions=workers=>agents.map(id=>checkbox('worker-'+id,agentName(id),workers.includes(id))).join('')
const confirmInfo=job=>job?.mode==='api'?notice(t('确认后将向选定服务发送对应材料，可能产生费用。生成文件仅保存在本机工作台，请检查后再使用。','Selected providers receive their assigned materials and may charge for usage. Inspect generated files before use.')):notice(t('确认后将调用所选 CLI 和已配置的模型，可能消耗额度。客户端可能附加本机指令或目录信息。产物只在工作台收集，不自动执行或覆盖源工程。','Calls use the selected CLIs and their configured providers. They can consume quota and include client instructions or paths. Outputs are collected here, never executed or applied automatically.'))

export function chooseLead(id) {
  lead=id
  for(const name of agents) {
    const control=$('[data-do="lead-'+name+'"]')
    control.setAttribute('aria-pressed',String(id===name))
    control.classList.toggle('chosen',id===name)
  }
  updateRoles()
}

const optionList=(ids,value)=>ids.map(id=>`<option value="${e(id)}" ${id===value?'selected':''}>${agentName(id)}</option>`).join('')
function updateRoles(){
  const method=$('#method').value
  const api=method==='api',team=method==='team'
  $('#apiMode').hidden=!api
  $('#cliMode').hidden=api
  $('#pairDesc').hidden=team
  $('#workerChoices').hidden=!team
  $('#sharedOption').hidden=team
  $('#pairDesc').textContent=api?t('主控做决策和复核，副手用经济模型逐项交付。','The lead decides and reviews. The deputy delivers one task at a time.'):
    t(agentName(lead)+' 拆解和复核，'+agentName(lead==='codex'?'zcode':'codex')+' 逐项执行。请在副手端选择经济模型。',agentName(lead)+' plans and reviews. '+agentName(lead==='codex'?'zcode':'codex')+' delivers. Set the lower-cost model in the deputy CLI.')
  const next=api?['deputy']:team?agents.filter(a=>$('#worker-'+a).checked):[lead==='codex'?'zcode':'codex']
  allowed=next
  for(const item of document.querySelectorAll('.task-agent'))item.innerHTML=optionList(allowed,item.value)
  if(!api)wipeFields()
  paintCost()
}
export function paintCost(){
  const cap=Number($('#maxTasks').value)
  const manual=$('#manual').checked
  const work=manual?document.querySelectorAll('.plan-row').length:cap
  const leadCalls=manual?1:2
  const correction=$('#autoRework').checked
  const total=leadCalls+work+(correction?work+1:0)
  $('#budgetNote').textContent=t('最多 '+total+' 次调用，含主控 '+(leadCalls+Number(correction))+' 次'+(correction?'，已计入一轮返工':''), 'Up to '+total+' calls, including '+(leadCalls+Number(correction))+' lead calls'+(correction?' and one correction':''))
}

export function createForm(state,{context='',copy}={}){
  const pick=agents.includes(copy?.lead)?copy.lead:'codex'
  const direct=state.direct
  const method=copy?.mode==='native'?copy.strategy??'team':
    direct.enabled&&(copy?.mode==='api'||direct.routes||!agents.every(a=>state.agents[a].available))?'api':'pair'
  const explicit=!!copy?.manual
  const target=copy?.strategy==='team'?copy.workers:agents
  modal(t('新建工程','New project'),`
    ${field('title',t('工程名称','Project name'),`<input type="text" id="title" data-track maxlength="80" placeholder="${t('例如，命令面板快捷搜索','e.g. Command palette search')}" value="${e(copy?.title||'')}">`)}
    ${field('brief',t('开发目标','Objective'),`<textarea id="brief" data-track maxlength="6000" rows="3" placeholder="${t('描述要交付什么，以及怎样算完成…','What should the agents deliver? How will you verify it?')}">${e(copy?.brief||'')}</textarea>`)}
    <div class="field split-label"><label for="context">${t('项目材料','Project context')}</label>
      <label class="link file-label">${icon('link',14)}${t('添加文本文件','Attach text')}<input type="file" id="sourceFile" multiple hidden></label></div>
    <textarea id="context" rows="2" maxlength="18000" data-track placeholder="${t('可选 · 粘贴接口、关键代码或已核对的交接包','Optional · Paste an API, source excerpt or reviewed handoff')}">${e(copy?.context??context)}</textarea>
    <div class="method-line">
      <div><label for="method" class="field">${t('协作方式','Workflow')}</label>
      <select id="method">
        ${direct.enabled?`<option value="api">${t('一主一副 · API 直连','Pair · Direct API')}</option>`:''}
        <option value="pair">${t('一主一副 · Codex 和 ZCode','Pair · Codex and ZCode')}</option>
        <option value="team">${t('自定义 · 多端并行','Custom · Parallel CLIs')}</option>
      </select></div>
      <div><label for="maxTasks" class="field">${t('子任务上限','Task cap')}</label>
      <select id="maxTasks">${[1,2,3,4,5,6].map(n=>`<option value="${n}">${n} ${t('项','')}</option>`).join('')}</select></div>
    </div>
    <div id="apiMode" hidden>${direct.enabled?(direct.routes?routePair(direct.routes):credentialFields(direct)):''}</div>
    <div id="cliMode">
    <div class="field">${t('谁负责拆解和复核','Lead planner & reviewer')}</div>
    <div class="agent-picks">${agents.map(id=>`<button type="button" data-do="lead-${id}">${badge(id)}${agentName(id)}<small>${missing(state,id)}</small>${icon('check',16)}</button>`).join('')}</div>
    <div class="workers" id="workerChoices" hidden><span>${t('子任务执行端','Workers')}</span>${workerOptions(target)}</div></div>
    <p id="pairDesc" class="pair-desc"></p>
    <div id="sharedOption">${checkbox('shareContext',t('也把完整目标和项目材料发给副手','Also share full objective and project context with deputy'),copy?.strategy==='pair'&&copy.shareContext===true)}</div>
    <div class="choice-row">${checkbox('manual',t('我来分配子任务','Assign tasks myself'),explicit)}
      <span id="gate" ${explicit?'hidden':''}>${checkbox('checkPlan',t('先看计划，再派发','Review plan before dispatch'),copy?.checkPlan??true)}</span>
      ${checkbox('autoRework',t('主控可返工一轮','One corrective pass'),false)}
      ${checkbox('requireVerification',t('验收前需测试记录','Require test record'),copy?.requireVerification??false)}</div>
    <p class="hint" id="extraCost" hidden>${t('主控可点名一项返工，重新跑它和下游，完成后再复核一次。','The lead may rerun one task and its dependants, then review once more.')}</p>
    <div id="manualRows" ${explicit?'':'hidden'}>${planRows(explicit?copy.tasks:[])}</div>
    ${referenceOptions(copy?.reference)}
    <div id="budgetNote"></div>
    ${hint(t('先保存本地草稿，预览并确认后才调用模型。不要把凭据写进任务。','This saves a local draft. Review and confirm before running. Keep secrets out.'))}
    ${actions(cancel()+primary('saveDraft',t('保存派工草稿','Save draft'),'next'))}`,{size:'large',cleanup:wipeFields})
  $('#method').value=method
  $('#maxTasks').value=String(copy?.maxTasks??(method==='team'?6:3))
  if($('#keyEditor'))bindCredentials(direct)
  $('#method').onchange=()=>{
    $('#maxTasks').value=$('#method').value==='team'?'6':'3'
    updateRoles()
  }
  for(const id of agents)$('#worker-'+id).onchange=updateRoles
  $('#maxTasks').onchange=paintCost
  chooseLead(pick)
  $('#title').focus()
}
export async function loadSourceFiles(files) {
  if(files.length>10)throw new Error(t('一次最多添加 10 个文本文件','Attach up to ten text files'))
  const box=$('#context')
  let next=box.value,count=0
  for(const file of files){
    if(file.size>72000 || /^\.|\.pem$|\.key$|credentials|secrets?\.|^id_rsa/i.test(file.name))throw new Error(t('请只添加不含凭据的小型文本文件','Attach small, non-secret text files only'))
    const content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    if(content.includes('\0'))throw new Error(t('无法添加二进制文件','Binary files are unsupported'))
    const clean=redact('--- '+file.name+' ---\n'+content)
    next+=(next?'\n\n':'')+clean.value
    count+=clean.count
    if(next.length>18000)throw new Error(t('材料总长不能超过 18,000 个字符，请只保留相关代码','Keep project context under 18,000 characters'))
  }
  box.value=next
  if(count)toast(t('已遮蔽 '+count+' 处疑似敏感信息','Masked '+count+' possible secrets'))
}
export function draftData(){
  const method=$('#method').value
  const workers=allowed
  const input={mode:method==='api'?'api':'native',lead:method==='api'?'lead':lead,workers,
    strategy:method==='team'?'team':'pair',maxTasks:Number($('#maxTasks').value),shareContext:$('#shareContext').checked,title:$('#title').value.trim(),brief:$('#brief').value.trim(),
    context:$('#context').value,checkPlan:$('#checkPlan').checked,autoRework:$('#autoRework').checked,
    requireVerification:$('#requireVerification').checked}
  if(!input.title||!input.brief)throw new Error(t('请填写工程名称和开发目标','Enter a project name and an objective'))
  if(!workers.length)throw new Error(t('请至少选择一位执行者','Choose at least one worker'))
  if($('#manual').checked){input.tasks=readPlan();input.checkPlan=false}
  if(input.tasks?.length>input.maxTasks)throw new Error(t('请调高子任务上限或减少分工','Raise the task cap or reduce assignments'))
  return input
}

function planRow(row,idx) {
  return `<div class="plan-row">
    <div class="row-spec">
      <input aria-label="ID" class="task-id" maxlength="24" value="${e(row.id??('t'+idx))}">
      <input aria-label="${t('任务标题','Task title')}" class="task-name" maxlength="80" placeholder="${t('任务标题','Task title')}" value="${e(row.title)}">
      <select aria-label="${t('执行端','Worker')}" class="task-agent">${optionList(allowed,row.owner)}</select>
      ${tool('removeTask',t('移除','Remove'),'close')}
    </div>
    <textarea rows="2" maxlength="1600" aria-label="${t('任务说明','Task description')}" class="task-desc" placeholder="${t('任务范围和负责的文件','Scope and assigned files')}">${e(row.task)}</textarea>
    <textarea rows="1" maxlength="1820" aria-label="${t('约定文件','Required files')}" class="task-paths mono" placeholder="${t('约定文件 · 可选，每行一个相对路径','Required files · Optional, one relative path per line')}">${e((row.paths??[]).join('\n'))}</textarea>
    <div class="criteria"><input class="task-check" aria-label="${t('验收条件','Acceptance criteria')}" maxlength="500" placeholder="${t('验收条件','Acceptance criteria')}" value="${e(row.criterion)}">
      <input class="task-after" aria-label="${t('前置 ID','Depends on')}" placeholder="${t('前置 ID · 选填','Depends on · optional')}" value="${e((row.after??[]).join(', '))}">
    </div></div>`
}
function planRows(tasks) {
  return hint(t('前置 ID 以逗号分隔，留空表示无依赖。副手默认只看自己的任务和直接上游。指定文件后，缺交、多交或改名都会暂停该任务。','Separate dependency IDs with commas. The deputy receives only its assignment and direct inputs by default. Required paths must match exactly.'))+
    '<div id="planRows">'+tasks.map((row,i)=>planRow(row,i+1)).join('')+'</div>'+
    button('addTask',t('添加子任务','Add task'),{symbol:'plus',className:'link'})
}
export function addTask() {
  const ids=Array.from(document.querySelectorAll('.task-id'),n=>n.value)
  if(ids.length>=6)throw new Error(t('最多 6 个子任务','Up to six tasks'))
  let i=1
  while(ids.includes('t'+i))i++
  $('#planRows').insertAdjacentHTML('beforeend',planRow({owner:lead==='codex'?'zcode':'codex'},i))
  if($('#budgetNote'))paintCost()
  $('#planRows .plan-row:last-child .task-name').focus()
}
export function readPlan(){
  return [...document.querySelectorAll('.plan-row')].map(row=>{
    const val=key=>row.querySelector('.task-'+key).value.trim()
    return {id:val('id'),title:val('name'),owner:val('agent'),task:val('desc'),criterion:val('check'),after:val('after').split(/[,，\s]+/).filter(Boolean),
      paths:val('paths').split('\n').map(p=>p.trim()).filter(Boolean)}
  })
}
export function editPlan(job) {
  lead=job.lead
  allowed=job.workers
  modal(t('确认任务分工','Review assignments'),hint(t('执行端范围','Enabled workers')+' · '+job.workers.map(agentName).join(' / '))+planRows(job.tasks)+
    reworkHint(job)+
    hint(t('任务上限 '+(job.maxTasks??6)+' 项，每项执行一次，主控最后复核。','Task cap '+(job.maxTasks??6)+'. Each task runs once before review.'))+
    confirmInfo(job)+actions(cancel()+primary('approvePlan',t('确认并派发','Approve & run'),'next')),{size:'large'})
}

const reworkHint=job=>job.autoRework&&!job.autoReworkUsed?notice(t('已授权主控自动返工一轮。若复核发现问题，可退回一项并重做下游，再次复核后停止。','One automatic corrective pass is enabled. This re-runs a task and its dependants, followed by a second review.')):''

export function spec(job,state,run=false) {
  const api=job.mode==='api'
  const ok=api?JSON.stringify(job.routes)===JSON.stringify(state.direct.routes):[job.lead,...job.workers].every(id=>state.agents[id]?.available)
  const runs=(job.manual?job.tasks.length:(job.maxTasks??6))+1
  const cost=job.checkPlan&&!job.manual?1:(job.manual?0:1)+runs*(job.autoRework?2:1)
  const content=`<div class="meta-row">${statusTag(job.status)}${nameTag(job.lead)}<span>→</span>${job.workers.map(nameTag).join('')}</div>
    ${routePair(job.routes)}${meterDetails(job)}${referenceReport(job)}
    ${api&&!ok?notice(t('此工程的模型与当前设置不同。请恢复原配对，或复制为新草稿。','Reconnect the original models or duplicate this job.')):''}
    ${job.mode!=='demo'&&job.strategy==='pair'?hint(job.shareContext?t('主控和副手都会收到完整项目材料。','Both models receive full materials.'):t('仅主控收完整目标与材料。副手收到分工说明、验收条件、直接依赖及相关返工内容。请确认主控未转发敏感内容。','Only the lead receives all materials directly. The deputy sees the written assignment, direct dependencies and rework. Review what the lead forwards.')):''}
    <h3>${e(titleFor(job))}</h3><p class="copy-text">${e(job.brief)}</p>
    ${job.context?'<h3>'+t('项目材料','Context')+'</h3><pre>'+e(job.context)+'</pre>':''}
    ${job.tasks.map(item=>`<div class="task-spec">${nameTag(item.owner)}<strong>${e(taskTitle(job,item))}</strong>
       <p>${e(item.task)}</p><small>${e(item.criterion)}</small>
       ${item.paths?.length?'<p class="mono">'+e(item.paths.join('\n'))+'</p>':''}</div>`).join('')}
    ${reworkHint(job)}
    ${job.requireVerification?hint(t('验收本次交付前，需录入独立测试通过的记录。','A passing independent test record is required before acceptance.')):''}
    ${run&&[job.lead,...job.workers].includes('codex')?profileHint(state):''}
    ${run?hint(job.checkPlan&&!job.manual?t('本轮仅调用主控 1 次，等待你确认拆解结果','One planning call. Execution waits for your approval.'):
    t('预计最多 '+cost+' 次 '+(api?'API':'CLI')+' 调用，不含手动重试','Up to '+cost+' calls, excluding manual retries'))+confirmInfo(job):''}`
  const controls=run?(ok?primary('confirmStart',t('确认调用','Confirm & run'),'next'):primary('connections',t('检查连接','Check connections'),'link')):
    (job.mode!=='demo'?button('duplicate',t('复制为新草稿','Duplicate as draft'),{symbol:'copy'}):'')
  modal(run?t('确认派发内容','Review dispatch'):t('工程说明','Project brief'),content+actions(button('close',t('关闭','Close'))+controls))
}
export function inspectTask(job,id) {
  const task=job.tasks.find(item=>item.id===id)
  if(!task)return
  const available=job.mode!=='demo'&&['ready','changes','failed','interrupted'].includes(job.status)
  const result=task.output
  const download=result?button('downloadTask',t('单独下载','Download task'),{id,symbol:'import'}):''
  modal(taskTitle(job,task),`<div class="meta-row">${nameTag(task.owner)}${statusTag(task.status)}
    <span class="mono">${e(task.id)}</span><span>${t('第 ','Attempt ')}${task.attempts}${t(' 次','')}</span></div>
    <h3>${t('任务范围','Scope')}</h3><p class="copy-text">${e(task.task)}</p>
    <h3>${t('验收条件','Acceptance criteria')}</h3><p class="copy-text">${e(task.criterion)}</p>
    ${task.paths?.length?'<h3>'+t('约定文件','Required files')+'</h3><pre>'+e(task.paths.join('\n'))+'</pre>':''}
    <h3>${t('前置任务','Dependencies')}</h3><p>${e(task.after.join(' · ')||t('无','None'))}</p>
    ${task.feedback?'<h3>'+t('返工要求','Requested changes')+'</h3><p>'+e(task.feedback)+'</p>':''}
    ${task.error?'<div class="problem">'+e(task.error)+'</div>':''}
    ${result?`<h3>${t('执行端回报','Worker report')}</h3><p>${e(result.summary)}</p>
      ${[...result.checks,...result.risks].map(x=>'<p>· '+e(x)+'</p>').join('')}
      ${filesOf(job).map((file,index)=>file.task.id!==id?'':button('file',file.path,{symbol:'file',id:index,className:'link artefact'})).join('')}`:''}
    ${actions(button('close',t('关闭','Close'))+download+(available?primary('rework',t('指定返工','Request changes'),'pen',id):''))}`)
}
export function fileView(job,index) {
  const file=filesOf(job)[index]
  if(!file)return
  modal(file.path,nameTag(file.task.owner)+hint(t('只读预览 · 文件未经执行','Read-only preview · This file has not been executed'))+
    '<pre class="source-code">'+e(file.content)+'</pre>'+actions(button('close',t('关闭','Close'))+primary('copyFile',t('复制代码','Copy code'),'copy',index)),{size:'large'})
}
export function actionDialog(action,id,job) {
  const [title,msg,label]={
    localReview:[t('改用独立复核','Switch to model review'),t('原会话将失去这项工程的复核权。确认后将单独调用 '+(job?.routes?.lead.model||agentName(job?.lead))+' 复核一次，可能消耗额度。副手不会重跑。','This replaces the originating session as reviewer. One separate model review will consume quota. The deputy will not run again.'),t('确认更换并复核','Switch & review')],
    recheck:[t('带测试记录复核','Recheck with evidence'),t('把下方记录与当前交付发给主控复核一次。不会重跑子任务。','Send these test results and the current files to the lead once. No subtasks will rerun.'),t('提交复核','Recheck')],
    cancelJob:[t('取消调度','Cancel job'),t('将停止本次调度，保留已交付的结果。已发送的请求可能仍会计入用量。','Stops pending work and keeps delivered outputs. Submitted requests may still count toward usage.'),t('确认取消','Stop job')],
    retry:[t('重试未完成项','Retry unfinished work'),t('保留已完成任务，重试失败项和受影响的后续步骤。','Keeps completed work and retries failed or affected steps.'),t('重试','Retry')],
    restore:[t('恢复上一版','Restore previous results'),t('恢复返工前的产物和复核意见，调度记录仍保留。','Restores the files and review before rework. The event log is kept.'),t('恢复','Restore')],
    rework:[t('指定返工','Request changes'),t('重做所选任务和依赖它的下游任务，继续其余未完成项，再交主控复核。保留前一版结果供恢复。','Rerun this task and its dependants, resume unfinished work, then review. One prior version is retained.'),t('提交返工','Send feedback')]
  }[action]
  modal(title,hint(msg)+(action==='rework'?field('feedback',t('修改要求','Feedback'),'<textarea id="feedback" rows="4" maxlength="1000"></textarea>'):'')+
    (action==='recheck'?'<pre>'+e(job.verification.summary)+'</pre>':'')+
    (['rework','retry','recheck'].includes(action)?confirmInfo(job):'')+
    actions(cancel()+primary({localReview:'confirmLocalReview',recheck:'confirmRecheck',rework:'confirmRework',retry:'confirmRetry',restore:'confirmRestore',cancelJob:'confirmCancel'}[action],label,'next',id)))
}

export function review(job){modal(t('复核与测试','Review & tests'),nameTag(job.lead)+reviewHTML(job)+actions(button('close',t('关闭','Close'))))}
export function testRecord(job){
  modal(t('录入测试结果','Record test results'),`
    ${hint(t('只记录你或外部工具实际执行的结果。记录与本版交付绑定，返工后需要重新测试。请勿附带凭据。','Record tests run outside CoYde. This record applies only to this delivery. Retest after edits. Do not include credentials.'))}
    ${field('outcome',t('测试结论','Outcome'),`<select id="outcome"><option value="">${t('请选择','Select')}</option>
      <option value="pass">${t('通过','Passed')}</option><option value="fail">${t('未通过','Failed')}</option></select>`)}
    <div id="selectTask" hidden>${field('failureTask',t('需要修改的任务','Task to correct'),`<select id="failureTask">
      ${job.tasks.map(t=>'<option value="'+e(t.id)+'">'+e(t.title)+' · '+agentName(t.owner)+'</option>').join('')}</select>`)}</div>
    ${field('testSummary',t('测试记录','Test record'),`<textarea data-track id="testSummary" maxlength="1000" rows="5"
      placeholder="${t('测试命令、用例数量、实际与预期结果…','Command, test count, expected vs. actual result…')}"></textarea>`)}
    ${hint(t('保存只会更新本地记录，不会自动执行命令或发起返工。','Saving never runs a command or starts a rework pass.'))}
    ${actions(cancel()+primary('saveTests',t('保存记录','Save record'),'check'))}`)
  $('#outcome').onchange=()=>{$('#selectTask').hidden=$('#outcome').value!=='fail'}
}
export function historyLog(job){
  modal(t('调度记录','Job history'),'<ol class="timeline">'+job.events.slice().reverse().map(ev=>
    `<li><span>${e(eventText(job,ev))}</span><time>${e(new Date(ev.at).toLocaleDateString())} ${time(ev.at)}</time></li>`).join('')+'</ol>')
}
export function search(state,job) {
  modal(t('搜索工程','Find projects'),`<input id="search" type="search" aria-label="Search" placeholder="${t('按工程名搜索','Search by name')}"><div class="matches"></div>`)
  const fn=()=>$('.matches').innerHTML=projectLinks(state,job,$('#search').value)||hint(t('没有匹配的工程','No matches'))
  $('#search').oninput=fn
  $('#search').focus();fn()
}
export function connections(state) {
  modal(t('连接管理','Connections'),`${connectionCard(state)}<h3>${t('本机 CLI','Local CLIs')}</h3><div class="endpoints">${agents.map(id=>`<div>${nameTag(id)}
      <span>${state.agents[id].available?t('检测到程序','Detected'):t('未接入','Not detected')}</span></div>`).join('')}</div>
    ${hint(t('程序可用不代表已登录。派发时使用客户端自己的账号与模型设置，不在此收集密钥。','Detection does not check sign-in. CLI runs use each client’s account and model settings.'))}
    ${profileHint(state)}
    <h3>${t('从 Agent 派发 · MCP','Dispatch from an agent · MCP')}</h3>
    ${hint(t('让已有的 Codex 或 ZCode 会话直接提交工程、读取进度和取回交付。默认只保存草稿，由你在调度台确认开工。','Submit projects from a Codex or ZCode session, track progress and read outputs. By default, drafts wait for your approval in the dashboard.'))}
    ${primary('configure',t('获取接入配置','Get MCP configuration'),'link')}
    <h3>${t('连接本机客户端','Local setup')}</h3>
    ${hint(t('双击 CoYde.cmd，或在项目目录运行下方命令。仅演练时不需要安装 CLI。','Launch CoYde.cmd or run this from the project. The walkthrough works without either CLI.'))}
    <pre>node bin/serve.mjs --agents --port ${location.port}</pre>
    ${hint(t('若未检测到，请在启动前用 COYDE_CODEX_BIN 与 COYDE_ZCODE_BIN 指定可执行文件或 CLI 脚本的绝对路径。','Set COYDE_CODEX_BIN and COYDE_ZCODE_BIN to absolute paths if auto-detection fails.'))}
    ${actions(primary('close',t('完成','Done'),'check'))}`)
}

export function connectionSetup(config) {
  modal(t('从 Agent 派发 · MCP','Dispatch from an agent · MCP'),`
    <div class="choice-row">
      ${agents.map(id=>button('config-'+id,agentName(id))).join('')}
    </div>
    <div id="instructions"></div>
    <pre id="snippet" tabindex="0"></pre>
    ${checkbox('agentRun',t('允许主控直接运行、重试和取消工程','Allow the supervisor to run, retry and cancel jobs'),false)}
    <div id="sessionOption" hidden>${checkbox('sessionLead',t('让这个会话直接当主控，只调一次副手','Make this session the lead and call just one deputy'),true)}</div>
    <div id="permissionNote" aria-live="polite"></div>
    <h3>${t('接入后可以这样说','Try this after setup')}</h3>
    <p id="askAgent"></p>
    ${actions(button('connections',t('返回','Back'))+button('copyExample',t('复制示例','Copy example'),{symbol:'copy'})+primary('copyConfig',t('复制配置','Copy config'),'copy'))}`)
  let current='codex'
  function show(id) {
    current=id
    for(const a of agents){
      const tab=$('[data-do="config-'+a+'"]')
      tab.className=a===id?'primary':'secondary'
      tab.setAttribute('aria-pressed',String(a===id))
    }
    const enabled=$('#agentRun').checked
    $('#sessionOption').hidden=!enabled
    const session=enabled&&$('#sessionLead').checked
    $('#instructions').innerHTML=hint(id==='codex'?
      t('合并至 Codex 的 config.toml，已有同名段落时只保留一份。保存后新建会话。','Merge into Codex config.toml, keeping a single entry for this server. Start a new session.'):
      t('在 ZCode 的「设置 → MCP 服务器 → 新建 → JSON」粘贴完整配置。保存后新建会话。','Paste into ZCode Settings → MCP servers → New → JSON. Save and start a new session.'))
    $('#snippet').textContent=config[session?'session':enabled?'execute':'draft'][id]
    $('#permissionNote').innerHTML=session?notice(t('原会话直接派给另一端 CLI，或指定已配置的 API 副手。复核权绑定这次 MCP 连接，断开后可在调度台改由模型接手。允许读取本工作区并消耗模型额度。','Send one assignment to the opposite CLI or configured API deputy. Review is bound to this MCP connection. If disconnected, the operator can switch to a separate review. Grants local read access and quota usage.')):enabled?notice(t('此配置授权接入的 Agent 调用所选执行端，可能消耗模型额度。只交给可信的主控。','This grants the connected agent permission to call your CLIs and use model quota. Only grant access to a trusted supervisor.')):
      hint(t('默认允许创建草稿和查询本工作区的所有工程与文件。复制配置不会更改客户端。','Draft mode permits project submission and read access to all jobs and files in this workspace. Copying does not modify either client.'))
    const other=agentName(agents.find(a=>a!==id))
    $('#askAgent').textContent=session?t('你来当唯一主控，用 coyde_delegate 把 CSV 解析器交给 '+other+'，用 coyde_wait 收结果。你亲自检查空字段和引号转义，用 coyde_decide 提交意见，等我验收。','Be the sole lead. Use coyde_delegate to ask '+other+' for a CSV parser, then coyde_wait. Inspect empty fields and escaped quotes, use coyde_decide and wait for my approval.'):t('用 CoYde '+(enabled?'直接派工':'建一个草稿')+'，由 '+agentName(id)+' 主控，交给 '+other+' 实现 CSV 解析器，主控检查空字段和引号转义。'+(enabled?'完成后带回结果，等我验收。':'先给我看分工。'),
      'Use CoYde to '+(enabled?'dispatch a project':'create a draft')+' with '+agentName(id)+' as lead. Have '+other+' write a CSV parser. Review empty fields and escaped quotes. '+(enabled?'Bring back results for my approval.':'Show me the assignments first.'))
    $('[data-do="copyConfig"] span').textContent=t('复制配置','Copy config')
    $('[data-do="copyExample"] span').textContent=t('复制示例','Copy example')
  }
  for(const id of agents)$('[data-do="config-'+id+'"]').onclick=()=>show(id)
  $('#agentRun').onchange=$('#sessionLead').onchange=()=>show(current)
  show('codex')
}
