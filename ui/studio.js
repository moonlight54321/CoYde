import {initCompanions} from './companions.js'
import {sources,sections,suggestHandoff,buildHandoff,redact} from '/handoff.mjs'
import {$,dialog,escape as e,t,language,toggleLanguage,amount,icon,tool,button,primary,textButton,actions,cancel,field,hint,toast,fail,modal,close,api} from './studio-view.js'
import {openFile,fileAction} from './studio-import.js'

const box=$('#prompt')
const body=document.body
const drafts=new Map()
const activeKey='coyde.studio.active'
let state,current,packet,online=false,busy=false,context=null,editedDemo=null
const sample=()=>current?.id===null
const pending=()=>state.memory.proposals.filter(p=>p.status==='pending')
const sectionName=key=>t(...sections[key])
const roleName=role=>role==='user'?t('开发者','Developer'):'Agent'
const sessionName=id=>state.sessions.find(s=>s.id===id)?.title||t('未知会话','Unknown session')
const nav=(action,label,symbol)=>button(action,label,{className:'nav',symbol,size:17})
const sampleTitle=()=>t('命令面板快捷搜索','Command palette search')
const formatted=content=>e(content).replace(/\x60([^\x60\n]+)\x60/g,'<code>$1</code>')

function demo(){
  if(editedDemo)return editedDemo
  const imported=[
    ['user',t('目标：用 Ctrl + K 唤起命令面板，支持快速检索项目文件。','Goal: Open the command palette with Ctrl + K and search project files.')],
    ['assistant',t('临时讨论的全量扫描方案在大仓库里会卡顿，可以复用现在的文件索引。','Scanning every file can stall large repos. The existing file index can help.')],
    ['user',t('决定：复用本地索引，输入防抖 120 ms，最多显示 20 条结果。','Decision: Reuse the local index, debounce for 120 ms and show up to 20 results.')],
    ['assistant',t('已完成：接入模糊匹配和键盘导航，补了 8 个单元测试。','Done: Implemented fuzzy matching and keyboard navigation with 8 unit tests.')],
    ['user',t('待验证：中文输入法选词时，回车键可能误触发第一条结果。','Risk: Pressing Enter may open the first item while choosing an IME candidate.')],
    ['assistant',t('下一步：检查 isComposing 状态，增加输入法回归用例。','Next: Check isComposing and add an IME regression test.')]
  ].map(([role,content])=>({role,content}))
  const session={id:null,title:sampleTitle(),imported,turns:[]}
  return [session,{revision:0,items:suggestHandoff(session),title:session.title,note:''}]
}

async function refresh(){
  state=await api('state')
  if(!state.provider)online=false
}

function shell(){
  document.documentElement.lang=t('zh-CN','en')
  document.title=t('会话与交接','Sessions & handoff')+' · CoYde'
  const title=t('返回调度台','Back to dispatch')
  const dark=body.classList.contains('dark')
  const count=pending().length
  $('#sidebar').setAttribute('aria-label',t('工作区','Workspace'))
  $('#sidebar').innerHTML=`
    <div class="brand"><a href="/" aria-label="${title}"><img src="/mark.svg" alt="">CoYde</a>
      ${tool('dismiss',t('收起侧栏','Close sidebar'),'close')}</div>
    <a class="nav back" href="/">${icon('back',17)}${title}</a>
    <div class="sidebar-section">
      <div class="sidebar-title">${t('会话工具','Sessions')}</div>
      ${button('new',t('新建会话','New session'),{symbol:'plus',className:'nav new-btn'})}
      ${nav('import',t('导入会话','Import sessions'),'import')}
      <button class="nav" data-pets>${icon('goal',17)}${t('工作伙伴','Companions')}</button>
    </div>
    <div class="sidebar-section">
      <div class="sidebar-title">${t('项目上下文','Project context')}</div>
      ${nav('identity',t('开发角色','Agent role'),'terminal')}
      ${nav('requirements',t('需求文件','Requirements'),'file')}
      <button class="nav" data-do="memory">${icon('memory',17)}${t('长期记忆','Memory')}<span class="badge ${count?'pending':''}">${count||state.memory.entries.length}</span></button>
    </div>
    <div class="history">
      <div class="sidebar-title">${t('最近会话','Recent sessions')}${tool('filter',t('查找会话','Find session'),'search')}</div>
      <input type="search" id="filter" maxlength="80" placeholder="${t('按标题筛选','Filter by title')}" hidden aria-label="${t('查找会话','Find session')}">
      <div id="history"></div>
    </div>
    <footer>
      <div class="local-status"><span class="dot"></span>${t('本地工作区','Local workspace')}</div>
      ${tool('about',t('关于 CoYde','About CoYde'),'info','',18)}
    </footer>`
  $('#filter').oninput=drawHistory
  drawHistory()
  $('#topbar').innerHTML=`
    ${tool('panel',t('展开侧栏','Open sidebar'),'panel','',19)}
    <a class="home-link" href="/">${icon('back')}${t('调度台','Dispatch')}</a>
    <div class="breadcrumb">${icon('folder',17)}<span>${t('工作区','Workspace')}</span>${icon('right',13)}</div>
    <strong>${t('会话与交接','Sessions & handoff')}</strong>
    <div class="bar-controls">
      ${button('language',t('EN','中文'),{className:'lang-button',symbol:'globe',title:t('切换到英文','Switch to Chinese')})}
      ${tool('theme',dark?t('浅色外观','Light mode'):t('深色外观','Dark mode'),dark?'sun':'moon','',18)}
      ${button('packet',t('交接包','Handoff'),{className:'packet-toggle',symbol:'archive'})}
    </div>`
  $('#scrim').setAttribute('aria-label',t('关闭侧栏','Close sidebar'))
  $('#dropZone').innerHTML=`<div>${icon('import',28)}${t('松开以预览会话','Drop to preview')}</div>`
  composer()
}

function drawHistory(){
  const q=$('#filter').value.trim().toLowerCase()
  const entries = state.sessions.filter(row=>row.title.toLowerCase().includes(q))
  const sampleButton = !q||sampleTitle().toLowerCase().includes(q)
    ? `<button class="nav session-entry ${sample()?'current':''}" data-do="sample" title="${sampleTitle()}">
      ${icon('command')}<span>${sampleTitle()}</span><small>${t('示例','Demo')}</small></button>` :''
  $('#history').innerHTML=sampleButton+entries.map(s=>
    `<button class="nav session-entry ${s.id===current?.id?'current':''}" data-do="session" data-id="${e(s.id)}" title="${e(s.title)}">
      ${icon('chat')}<span>${e(s.title)}</span></button>`
  ).join('')||hint(t('没有匹配的会话','No matching sessions'))
}

function composer(){
  const active=online&&state.provider
  const label=active?active.model:t('本地记录','Local notes')
  box.placeholder=sample()
    ?t('写下新任务，发送时将新建会话…','Start a new task in a separate session…')
    :active?t('写下问题，发送前可检查完整上下文…','Ask the model. Review the full request before sending…')
    :t('写下决定、进展或下一步，Enter 保存…','Add a decision, update, or next step. Enter to save…')
  box.setAttribute('aria-label',t('输入消息','Message'))
  $('.toolbar').innerHTML=`
    ${tool('import',t('导入会话文件','Import session file'),'link','',18)}
    <button type="button" class="mode ${active?'online':''}" data-do="mode" title="${e(label)}">
      ${icon(active?'spark':'pc')}<span>${e(label)}</span>${icon('down',14)}</button>
    <button type="button" class="inspect" data-do="inspect" aria-label="${t('查看上下文','View context')}">
      ${icon('eye',17)}<span>${t('上下文','Context')}</span></button>
    <button id="send" class="primary" title="${active?t('预览发送','Preview request'):t('保存到本机','Save locally')}"
      aria-label="${active?t('预览发送','Preview request'):t('保存到本机','Save locally')}">${icon('arrow',19)}</button>`
}

function transcript(){
  const rows=sources(current)
  $('#threadHeader').innerHTML=`<div class="thread-title"><h1 title="${e(current.title)}">${e(current.title)}</h1>
      ${sample()?'<span class="tag demo">'+t('示例','Demo')+'</span>':''}</div>
    <div class="thread-meta"><span>${amount(rows.length,'条消息','message')}</span><i></i>
      ${sample()?t('仅供预览','Preview only'):t('已读取信箱','Mailbox loaded')}
      ${sample()?textButton('saveDemo',t('保存为会话','Save as session'),'copy'):''}</div>`
  const messages=$('#messages')
  messages.setAttribute('aria-label',t('消息记录','Messages'))
  messages.innerHTML=rows.map(row=>{
    const {role,content,id,line}=row
    const clips=packet.items.filter(item=>item.sourceId===id)
    const source=e(id)+(line?' · L'+line:'')
    const who=role==='user'?t('开发者','Developer'):(id.startsWith('t')?current.turns.find(turn=>turn.id+'a'===id)?.model||'Agent':'Agent')
    const clipName=clips.length===1?sectionName(clips[0].section):amount(clips.length,'条摘录','excerpt')
    const clipped=clips.length?button('showClip',clipName,{symbol:'check',size:12,className:'clip-tag',id}):''
    const extras=role==='user'&&!sample()?tool('draft',t('提议记忆','Propose memory'),'memory',id,15)+
      (state.provider?tool('reflect',t('用模型提炼记忆','Suggest a memory with the model'),'spark',id,15):''):''
    return `<article tabindex="-1" class="message ${role}" data-source="${e(id)}">
       <div class="avatar">${icon(role==='user'?'terminal':'spark',18)}</div>
       <div class="message-body">
         <header><strong>${e(who)}</strong><small>${source}</small>${clipped}<div class="message-tools">
           ${extras}${tool('clip',t('加入交接包','Add excerpt'),'bookmark',id,15)}</div></header>
         <div class="content">${formatted(content)}</div>
       </div></article>`
  }).join('')||`<div class="empty-chat">
     <span class="empty-icon">${icon('chat',27)}</span>
     <h2>${t('开始一段会话','Start a session')}</h2>
     ${hint(t('写一条本地记录，或导入已有会话','Write a local note or import an existing session'))}
     ${button('import',t('导入会话','Import session'),{symbol:'import'})}
   </div>`
}

function drawPacket(){
  $('#packet').setAttribute('aria-label',t('交接包','Handoff'))
  const entries=packet.items.map((item,index)=>({...item,index}))
  const count=entries.length
  const groups=Object.keys(sections).map(section=>{
    const selected=entries.filter(item=>item.section===section)
    if(!selected.length)return ''
    return `<section class="clip-section ${section}">
      <h3>${icon(section,15)}${sectionName(section)}</h3>
      ${selected.map(item=>{
        const {index,sourceId,quote}=item
        return `<div class="excerpt" data-ref="${e(sourceId)}">
           <button class="clip-text" data-do="source" data-id="${index}" title="${t('定位原文','View source')}">${e(quote)}</button>
           <div class="clip-meta">
             ${textButton('source',sourceId,'link',index)}
             ${tool('editClip',t('编辑摘录','Edit excerpt'),'pen',index,14)}
             ${tool('removeClip',t('移除摘录','Remove excerpt'),'close',index,15)}
           </div>
         </div>`
      }).join('')}
    </section>`
  }).join('')
  const notice=sample()?t('示例仅供预览','Preview only'):packet.revision?t('草稿已保存','Draft saved'):t('暂未保存','No saved draft')
  const nothing=!packet.note.trim()&&!count
  $('#packet').innerHTML=`<header class="packet-header">
      <div class="packet-title">${icon('archive',20)}<h2>${t('交接包','Handoff')}</h2><span class="packet-count">${count}</span>
        ${tool('hidePacket',t('关闭交接包','Close handoff'),'close','',19)}</div>
      <div class="packet-tools">${textButton('extract',t('提取候选','Find excerpts'),'scan')}
        ${textButton('note',t('手写补充','Add note'),'pen')}</div>
    </header>
    <div class="clips">
      ${packet.title&&!sample()?'<h3 class="packet-name">'+e(packet.title)+'</h3>':''}
      ${groups}
      ${packet.note?`<section class="clip-section"><h3>${icon('pen',15)}${t('手写补充','Handoff note')}</h3>
        <button class="clip-text" data-do="note">${e(packet.note)}</button></section>`:''}
      ${nothing?`<div class="empty-packet"><span class="empty-icon">${icon('bookmark',21)}</span><h3>${t('还没有摘录','No excerpts yet')}</h3>
        ${hint(t('点消息旁的书签，或从有「决定」「下一步」等标记的原文中提取候选','Click a bookmark, or find labeled lines like “Decision” and “Next” in the transcript.'))}</div>`:''}
    </div>
    <footer class="packet-footer">
      <div class="packet-stats"><span>${icon('shield',14)}${notice}</span>
        <span>${nothing?'':amount(buildHandoff(current,packet,language()).markdown.length,'字符','character')}</span></div>
      ${button('previewPacket',t('预览并交接','Preview handoff'),{className:'primary review-btn',symbol:'next',disabled:nothing})}
    </footer>`
}

function dismiss(){
  body.classList.remove('nav-open','packet-open')
}

function render(){
  shell()
  transcript()
  drawPacket()
}

async function openSession(session,provided){
  const next=provided||await api('handoff',{id:session.id})
  if(current)drafts.set(current.id,box.value)
  current=session
  packet=next
  sessionStorage.setItem(activeKey,current.id??'sample')
  box.value=drafts.get(current.id)||''
  dismiss()
  render()
  $('#messages').scrollTop=current.id?$('#messages').scrollHeight:0
  $('.clips').scrollTop=0
}

async function added(session){
  await refresh()
  await openSession(session)
  box.focus()
}

async function savePacket(changes){
  const next={...packet,...changes}
  buildHandoff(current,next,language())
  packet=sample()?next:await api('saveHandoff',{...next,id:current.id})
  if(sample())editedDemo=[current,packet]
  const clips=$('.clips').scrollTop
  const messages=$('#messages').scrollTop
  close(true)
  transcript()
  drawPacket()
  $('.clips').scrollTop=clips
  $('#messages').scrollTop=messages
}
function focusSource(id){
  dismiss()
  const node=Array.from(document.querySelectorAll('.message')).find(el=>el.dataset.source===id)
  if(!node)throw new Error(t('找不到原消息','Source message not found'))
  document.querySelectorAll('.focused').forEach(el=>el.classList.remove('focused'))
  node.classList.add('focused')
  node.focus({preventScroll:true})
  node.scrollIntoView({block:'center'})
}

function editClip(id,index) {
  const item=Number.isInteger(index)?packet.items[index]:null
  const row=sources(current).find(row=>row.id===(item?.sourceId||id))
  const text=row.content.replace(/\r\n?/g,'\n')
  const selected=window.getSelection()?.toString().trim()||''
  const candidate=suggestHandoff(current).find(c=>c.sourceId===id)
  const initial=item?.quote||(selected&&text.includes(selected)?selected:candidate?.quote||text.slice(0,1200))
  const section=item?.section||candidate?.section||'reference'
  context={index,row}
  modal(item?t('编辑摘录','Edit excerpt'):t('加入交接包','Add to handoff'),
    field('section',t('分类','Section'),`<select id="section">${Object.keys(sections).map(key=>
      `<option value="${key}" ${key===section?'selected':''}>${sectionName(key)}</option>`).join('')}</select>`)+
    `<details class="source-details"><summary>${t('对照原文','Check source')} · ${roleName(row.role)} · ${e(row.id)}</summary>
      <pre>${e(text)}</pre></details>`+
    field('quote',t('原文摘录','Verbatim excerpt'),`<textarea id="quote" data-track maxlength="1200" rows="5"></textarea>`)+
    hint(t('保留原消息中的连续文字。如需改写，请使用手写补充','Keep a continuous passage from the source. Use a note for your own wording.'))+
    actions(cancel()+primary('saveClip',t('保存摘录','Save excerpt'))))
  $('#quote').defaultValue=initial
  $('#quote').focus()
}

async function saveClip(){
  const {row,index}=context
  const text=$('#quote').value.trim()
  // Textareas normalize line feeds. Save the exact original substring, including CRLF.
  const normalized=row.content.replace(/\r\n?/g,'\n')
  const begin=normalized.indexOf(text)
  if(begin<0||!text)throw new Error(t('请保留来自原消息的一段连续文字','Select a continuous passage from the original message'))
  let quote=text
  if(!row.content.includes(text)){
    const raw=row.content
    const exact=Array.from(raw.matchAll(/\r\n?|[^\r]/g))
    const start=exact[begin].index
    const end=exact[begin+text.length]?.index??raw.length
    quote=raw.slice(start,end)
  }
  const items=packet.items.slice()
  const entry={sourceId:row.id,section:$('#section').value,quote}
  if(Number.isInteger(index))items[index]=entry
  else items.push(entry)
  await savePacket({items})
  toast(t('交接包已更新','Handoff updated'))
}

function candidates(){
  const items=suggestHandoff(current).filter(c=>!packet.items.some(p=>p.sourceId===c.sourceId&&p.quote===c.quote))
  context={items}
  modal(t('提取交接候选','Find excerpts'),
    hint(t('在本机按行识别「目标」「决定」「待验证」等标记，勾选后才加入交接包','Find labeled lines such as Goal, Decision and Risk locally. Only checked items are added.'))+
    (items.length?`<div class="records">${items.map((item,i)=>
      `<label class="log-row"><input type="checkbox" data-candidate="${i}" ${i<20-packet.items.length?'checked':''}>
       <span><small>${sectionName(item.section)} · ${e(item.sourceId)}</small>${e(item.quote)}</span></label>`).join('')}</div>`:
      hint(t('没有新的候选。也可用消息旁的书签手动摘录','No new suggestions. Use a message bookmark to select an excerpt manually.')))+
    actions(cancel()+button('useCandidates',t('加入交接包','Add selected'),{className:'primary',disabled:!items.length})))
}

function editNote(){
  modal(t('手写补充','Handoff note'),
    field('packetTitle',t('交接标题（可选）','Title (optional)'),'<input type="text" id="packetTitle" maxlength="80" data-track>')+
    field('packetNote',t('补充说明','Note'),'<textarea id="packetNote" rows="6" maxlength="1000" data-track></textarea>')+
    hint(t('补充说明将单独列出，不会被标成会话原文','Your note appears separately from the verbatim excerpts.'))+
    actions(cancel()+primary('saveNote',t('保存','Save'))))
  $('#packetTitle').defaultValue=packet.title
  $('#packetNote').defaultValue=packet.note
  $('#packetNote').focus()
}

function previewPacket(){
  const reviewed=buildHandoff(current,packet,language())
  context={reviewed}
  modal(t('预览交接包','Preview handoff'),
    `<div class="preview-info"><span>${icon('shield')}${t('已遮蔽 '+reviewed.redactions+' 处',reviewed.redactions+' masked')}</span>
      <small>${amount(packet.items.length,'条摘录','excerpt')} · Markdown</small></div>
      <textarea id="packetText" class="raw" spellcheck="false" readonly aria-label="Markdown"></textarea>`+
    hint(t('请核对自动遮蔽可能遗漏的信息。派给 Agent 会在调度台打开草稿，暂不执行','Check for details the filter may have missed. Dispatch opens a draft without running it.'))+
    actions(textButton('copyPacket',t('复制','Copy'),'copy')+textButton('downloadPacket',t('下载 .md','Save .md'),'import')+
      button('resume',t('接续新会话','Continue in chat'),{symbol:'chat'})+primary('dispatch',t('派给 Agent','Dispatch to Agent'),'branch')),
    {size:'wide'})
  $('#packetText').value=reviewed.markdown
}

function reviewedPacket(){
  const packetText=buildHandoff(current,packet,language()).markdown
  if(context?.reviewed?.markdown!==packetText||$('#packetText')?.value!==packetText) {
    throw new Error(t('交接内容有变化，请重新预览','The handoff changed. Preview it again.'))
  }
  return packetText
}

function downloadPacket(){
  const file=new Blob([reviewedPacket()],{type:'text/markdown;charset=utf-8'})
  const url=URL.createObjectURL(file)
  const a=document.createElement('a')
  a.href=url
  a.download='CoYde-handoff.md'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}

function editFile(key){
  const original=state.files[key]
  context={key,original}
  modal(key==='identity'?t('开发角色','Agent role'):t('需求文件','Requirements'),
    `<div class="preview-info"><span>${icon('file')}mailbox/${key}.md</span><small>UTF-8 · Markdown</small></div>
      <textarea id="editor" class="raw" spellcheck="false" data-track aria-label="Markdown"></textarea>`+
    hint(t('下一轮读取新内容。HTML 注释仅保留在本地文件中','Changes apply on the next turn. HTML comments stay in the local file.'))+
    actions(cancel()+primary('save',t('保存修改','Save changes'))),{size:'wide'})
  $('#editor').defaultValue=original
  $('#editor').focus()
}

function expired(p){
  return state.memory.history.slice(p.baseVersion).some(h=>h.action==='rollback'||h.entryId===p.targetId)
}

function memory(){
  const m=state.memory
  const item=(p,waiting)=>{
    const previous=m.entries.find(row=>row.id===p.targetId)
    const stale=waiting&&expired(p)
    const label=stale?t('已过期','Expired'):p.reason?t('模型提议','Model suggestion'):t('待审核','Pending')
    return `<div class="memory-row">
      <div class="memory-meta">${waiting?'<span class="tag">'+label+'</span>':''}
       ${e(sessionName(p.sourceSessionId))} · ${e(p.sourceTurnId)}</div>
      ${previous?'<del>'+e(previous.text)+'</del>':''}<p>${e(p.text)}</p>
      <div class="row-actions">${textButton('locate',t('定位原文','View source'),'link',p.id)}
       ${waiting?button('reject',t('驳回','Reject'),{id:p.id})+button('accept',t('确认','Approve'),{id:p.id,className:'primary',disabled:stale})
          :button('revise',t('修订','Revise'),{id:p.id,symbol:'pen',size:14})}</div>
    </div>`
  }
  const history=[...m.history,{version:0}].sort((a,b)=>b.version-a.version)
  const version=c=>c.action==='accept'?t('确认','Accepted')+' '+c.entryId:
    c.action==='rollback'?t('恢复到','Restored')+' v'+c.targetVersion:t('初始版本','Initial version')
  modal(t('长期记忆','Memory')+' · v'+m.version,
    hint(t('只有确认过的内容会进入其他会话。驳回不会改变当前版本','Only approved entries carry over to other sessions. Rejection keeps the current version.'))+
    (pending().length?'<h3>'+t('待审核','Pending')+'</h3>'+pending().map(p=>item(p,true)).join(''):'')+
    '<h3>'+t('已确认','Approved')+' · '+m.entries.length+'</h3>'+
    (m.entries.map(p=>item(p,false)).join('')||hint(t('在开发者消息旁点击记忆图标，提议跨会话偏好','Use the memory icon on a developer message to propose a preference.')))+
    (m.version?'<h3>'+t('版本记录','History')+'</h3>'+history.map(c=>
      `<div class="history-row"><span>v${c.version} · ${e(version(c))}</span>
       ${c.version<m.version?textButton('rollback',t('恢复此版','Restore'),'clock',c.version):'<small>'+t('当前','Current')+'</small>'}</div>`).join(''):''))
}

function propose(id,revision=false){
  const entry=revision?state.memory.entries.find(item=>item.id===id):null
  const row=revision?null:sources(current).find(row=>row.id===id&&row.role==='user')
  if(!entry&&!row)throw new Error(t('来源已更改，请刷新','Source changed. Reload the page.'))
  context=entry?{id:entry.sourceSessionId,sourceTurnId:entry.sourceTurnId}:{id:current.id,sourceTurnId:row.id}
  const options=state.memory.entries.map(item=>
    `<option value="${e(item.id)}" ${entry?.id===item.id?'selected':''}>${e(item.text.slice(0,60))}</option>`).join('')
  const value=entry?.text??row.content
  modal(revision?t('修订记忆','Revise memory'):t('提议记忆','Propose a memory'),
    field('target',t('记忆条目','Memory entry'),`<select id="target" ${revision?'disabled':''}>
      <option value="">${t('新增一条','New entry')}</option>${options}</select>`)+
    field('suggestion',t('希望跨会话沿用的内容','Reusable preference'),'<textarea id="suggestion" rows="5" maxlength="2000" data-track></textarea>')+
    hint(t('提交后需要再次确认。避免加入密钥和身份信息','Approval is required after submission. Omit secrets and identifying details.'))+
    actions(cancel()+primary('submitDraft',t('提交审核','Submit for review'))))
  $('#suggestion').defaultValue=redact(value).value.slice(0,2000)
  $('#suggestion').focus()
}
function mode(){
  const provider=state.provider
  modal(t('记录与模型','Notes & model'),
    `<section class="choice"><h3>${icon('pc')}${t('本地记录','Local notes')}</h3>
      ${hint(t('消息只保存到本机工作区，不会触发模型请求','Save notes locally without invoking a model.'))}
      ${button('offline',online?t('改用本地记录','Use local notes'):t('当前模式','Active'),{disabled:!online})}</section>
      <section class="choice"><h3>${icon('spark')}${e(provider?.model||t('模型未配置','No model configured'))}</h3>
      ${provider?hint(provider.origin)+hint(t('每次发送前都会预览内容，服务可能计费','Review before each request. Your provider may charge for usage.'))+
       button('connect',online?t('当前模式','Active'):t('切换至模型','Use model'),{className:'primary',disabled:online}):
       hint(t('在启动环境配置 COYDE_BASE_URL 和 COYDE_MODEL，按需设置 COYDE_API_KEY，然后以 --online 启动。请勿将密钥填入会话或信箱','Set COYDE_BASE_URL, COYDE_MODEL and optionally COYDE_API_KEY before starting the server with --online. Keep keys out of your sessions and mailbox.'))}</section>`)
}

async function inspectContext(){
  const request=await api('preview',{id:current.id,prompt:box.value.trim()||t('（下一条消息）','(next message)')})
  const receipt=request.receipt
  modal(t('下一轮上下文','Next-turn context'),
    `<div class="preview-info"><span>${icon('eye')}${amount(receipt.estimatedChars,'字符','character')}</span>
      <small>${t('记忆','Memory')} v${receipt.memoryVersion} · ${receipt.usedMemoryIds.length}</small></div>`+
    hint(sample()?t('示例消息不会进入新会话。如需沿用，请先保存副本或从交接包接续','Demo messages are omitted. Save a copy or continue from a handoff to include them.'):
      t('预算内省略了 '+receipt.omittedImports+' 条导入消息和 '+receipt.omittedTurns+' 轮历史','Omitted '+receipt.omittedImports+' imported messages and '+receipt.omittedTurns+' previous turns.'))+
    '<textarea class="raw" id="contextText" aria-label="Context" spellcheck="false" readonly></textarea>'+
    actions(primary('close',t('完成','Done'))),{size:'wide'})
  $('#contextText').value=JSON.stringify(request.messages,null,2)
}

async function prepare(kind,sourceTurnId){
  const view=await api('prepare',{kind,id:current.id,...(kind==='ask'?{prompt:box.value.trim()}:{sourceTurnId})})
  context=view
  modal(kind==='ask'?t('确认发送给模型','Review model request'):t('确认提炼记忆','Review memory request'),
    `<div class="preview-info"><span>${icon('spark')}${e(view.provider.model)}</span><small>${e(view.provider.origin)}</small></div>`+
    hint(kind==='ask'?t('即将发送以下完整上下文。服务可能计费，请检查其中的隐私信息','The full context below will be sent. Check for sensitive details and possible provider charges.'):
      t('仅将选中的用户发言和已确认记忆提供给模型。结果需要人工确认，服务可能计费','Shares the selected user message and approved memory. Suggestions require review. Provider fees may apply.'))+
    '<textarea id="confirmText" class="raw" readonly spellcheck="false" aria-label="Request"></textarea>'+
    actions(cancel()+primary('confirmSend',t('确认发送','Confirm send'),'next')),{size:'wide'})
  $('#confirmText').value=JSON.stringify(view.messages,null,2)
}

async function finishTurn(sessionId){
  box.value=''
  drafts.delete(current.id)
  await refresh()
  await openSession(await api('session',{id:sessionId}))
  box.focus()
}

async function confirmSend(){
  const {ticket,kind}=context
  const controller=new AbortController()
  modal(t('等待模型回复','Waiting for model'),hint(t('可以取消本次等待。已经发出的请求仍可能计费','You can cancel. Sent requests may still incur provider charges.'))+
    actions(cancel()),{cleanup:()=>controller.abort()})
  let data
  try {
    data=await api('confirm',{ticket},controller.signal)
  }catch(error){
    if(controller.signal.aborted){toast(t('已取消等待','Cancelled'));return}
    close(true)
    throw error
  }
  close(true)
  if(kind==='ask')return finishTurn(data.sessionId)
  if(data.proposal){await refresh();shell();memory()}
  else toast(t('未提取到新的长期约定','No new preferences found'))
}

async function act(action,id=''){
  switch(action){
    case 'close':close();break
    case 'dismiss':dismiss();break
    case 'panel':dismiss();body.classList.add('nav-open');break
    case 'packet':dismiss();body.classList.add('packet-open');break
    case 'hidePacket':dismiss();break
    case 'language':
      toggleLanguage()
      if(sample()&&!packet.revision) [current,packet]=demo()
      render()
      break
    case 'theme':
      body.classList.toggle('dark')
      localStorage.setItem('coyde.studio.theme',body.classList.contains('dark')?'dark':'light')
      shell()
      break
    case 'about':
      dismiss()
      modal(t('关于 CoYde','About CoYde'),
        '<h3>'+t('会话与交接','Sessions & handoff')+'</h3>'+
        hint(t('导入会话、选择原文、预览交接包，再把草稿带回调度台','Import a transcript, pick excerpts, inspect the handoff and take the draft to dispatch.'))+
        '<h3>'+t('创作者署名','Creator credit')+'</h3>'+hint('本工作台由ChatGPT6.3Astra持续模式耗时24小时开发')+
        actions(primary('close',t('完成','Done'))))
      break
    case 'filter':{
      const input=$('#filter')
      input.hidden=!input.hidden
      input.value=''
      drawHistory()
      if(!input.hidden)input.focus()
      break
    }
    case 'new':
      dismiss()
      modal(t('新建会话','New session'),field('title',t('会话标题','Session title'),
        `<input type="text" id="title" maxlength="80" autocomplete="off" placeholder="${t('例如，优化构建时间','For example, improve build time')}">`)+
        hint(t('读取开发角色、需求与已确认的记忆，不带入其他会话的原文','Start with the project role, requirements and approved memory. Previous transcripts are excluded.'))+
        actions(cancel()+primary('create',t('创建会话','Create session'))))
      $('#title').focus()
      break
    case 'create':{
      const session=await api('new',{title:$('#title').value.trim()||t('新会话','New session')})
      close(true)
      await added(session)
      break
    }
    case 'session':await refresh();await openSession(await api('session',{id}));break
    case 'sample':await openSession(...demo());break
    case 'saveDemo':{
      const session=await api('import',{format:'json',input:JSON.stringify({title:current.title,messages:current.imported})})
      await api('saveHandoff',{id:session.id,...packet,revision:0})
      await added(session)
      break
    }
    case 'import':dismiss();$('#importFile').click();break
    case 'identity':case 'requirements':dismiss();await refresh();shell();editFile(action);break
    case 'save':{
      const {key,original}=context
      const editor=$('#editor')
      let value=editor.value
      if(value===editor.defaultValue.replace(/\r\n?/g,'\n'))value=original
      else if(original.includes('\r\n')&&!original.replaceAll('\r\n','').includes('\n'))value=value.replaceAll('\n','\r\n')
      await api('save',{key,original,value})
      close(true)
      await refresh();shell()
      toast(t('已保存，下一轮生效','Saved for the next turn'))
      break
    }
    case 'memory':dismiss();await refresh();shell();memory();break
    case 'draft':case 'revise':propose(id,action==='revise');break
    case 'submitDraft':
      await api('propose',{...context,targetId:$('#target').value||undefined,text:$('#suggestion').value})
      await refresh();shell();memory()
      break
    case 'accept':case 'reject':
      await api('review',{proposalId:id,decision:action})
      await refresh();shell();memory()
      break
    case 'rollback':
      if(confirm(t('恢复到 v'+id+'？当前版本仍保留在历史中','Restore v'+id+'? This version will remain in history.'))){
        await api('rollback',{version:Number(id)})
        await refresh();shell();memory()
      }
      break
    case 'locate':{
      const item=[...state.memory.entries,...state.memory.proposals].find(row=>row.id===id)
      if(!item)throw new Error(t('未找到此条目','Entry not found'))
      close(true)
      await openSession(await api('session',{id:item.sourceSessionId}))
      focusSource(item.sourceTurnId)
      break
    }
    case 'clip':editClip(id);break
    case 'editClip':editClip('',Number(id));break
    case 'saveClip':await saveClip();break
    case 'removeClip':await savePacket({items:packet.items.filter((_,i)=>i!==Number(id))});break
    case 'source':focusSource(packet.items[Number(id)].sourceId);break
    case 'showClip':{
      body.classList.add('packet-open')
      const node=Array.from(document.querySelectorAll('.excerpt')).find(n=>n.dataset.ref===id)
      $('.excerpt.focused')?.classList.remove('focused')
      node?.classList.add('focused')
      node?.scrollIntoView({block:'nearest'})
      break
    }
    case 'extract':candidates();break
    case 'useCandidates':{
      const selected=Array.from(dialog.querySelectorAll('[data-candidate]:checked')).map(el=>context.items[Number(el.dataset.candidate)])
      if(!selected.length)throw new Error(t('请选择至少一条摘录','Select at least one excerpt'))
      await savePacket({items:packet.items.concat(selected)})
      break
    }
    case 'note':editNote();break
    case 'saveNote':await savePacket({title:$('#packetTitle').value.trim(),note:$('#packetNote').value.trim()});break
    case 'previewPacket':previewPacket();break
    case 'downloadPacket':downloadPacket();break
    case 'copyPacket':
      await navigator.clipboard.writeText(reviewedPacket())
      $('[data-do="copyPacket"] span').textContent=t('已复制','Copied')
      break
    case 'dispatch':
      sessionStorage.setItem('coyde.dispatch.v1',reviewedPacket())
      location.href='/#dispatch'
      break
    case 'resume':{
      const markdown=reviewedPacket()
      const session=sample()?await api('import',{format:'json',input:JSON.stringify({
        title:t('接续 · ','Continue · ')+(context.reviewed.title||'CoYde').slice(0,58),
        messages:[{role:'user',content:markdown}]
      })}):await api('resumeHandoff',{id:current.id,revision:packet.revision,language:language()})
      close(true)
      await added(session)
      break
    }
    case 'mode':await refresh();shell();mode();break
    case 'offline':case 'connect':online=action==='connect'&&!!state.provider;close(true);composer();box.focus();break
    case 'inspect':await inspectContext();break
    case 'reflect':await prepare('reflect',id);break
    case 'confirmSend':await confirmSend();break
    case 'send':
      if(!box.value.trim()){box.focus();break}
      if(online)await prepare('ask')
      else {
        const {sessionId}=await api('record',{id:current.id,prompt:box.value.trim()})
        await finishTurn(sessionId)
      }
      break
    default:await fileAction(action)
  }
}

async function run(action,id){
  if(busy){
    if(action==='close'&&dialog.open)close()
    return
  }
  busy=true
  if(action==='send')box.readOnly=true
  try{
    if($('#error'))$('#error').textContent=''
    await act(action,id)
  }catch(err){fail(err)}
  finally{busy=false;box.readOnly=false}
}

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-do]')
  if(button&&!button.disabled)run(button.dataset.do,button.dataset.id)
})
document.addEventListener('keydown',event=>{
  if(event.isComposing)return
  if(event.key==='Escape'&&!dialog.open)dismiss()
  if(event.altKey&&event.code==='KeyN'&&!dialog.open){event.preventDefault();run('new')}
  if(event.key==='Enter'&&!event.shiftKey){
    if(event.target===box){event.preventDefault();run('send')}
    else if(event.target.id==='title'){event.preventDefault();run('create')}
  }
})
$('#composer').onsubmit=event=>{event.preventDefault();run('send')}
function previewImport(file){
  if(busy||dialog.open)return
  try{openFile(file,added)}catch(err){fail(err)}
}
$('#importFile').onchange=event=>{
  previewImport(event.target.files[0])
  event.target.value=''
}
for(const type of ['dragover','dragleave','drop'])window.addEventListener(type,event=>{
  if(!event.dataTransfer.types.includes('Files'))return
  event.preventDefault()
  $('#dropZone').hidden=type!=='dragover'||dialog.open
  if(type==='drop')previewImport(event.dataTransfer.files[0])
})

async function init(){
  body.classList.toggle('dark',localStorage.getItem('coyde.studio.theme')==='dark')
  initCompanions()
  await refresh()
  const last=sessionStorage.getItem(activeKey)
  const id=state.sessions.find(s=>s.id===last)?.id||(!last&&state.sessions[0]?.id)
  if(id)await openSession(await api('session',{id}))
  else await openSession(...demo())
}
init().catch(err=>{
  $('#messages').textContent=err.message
  fail(err)
})
