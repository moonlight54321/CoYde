import {$,t,hint,escape as e,button,icon,modal,primary,language,actions} from './studio-view.js'
import {referenceDigest,compareJSON,feedbackFor,canReorder,reorderRows} from './json-compare.mjs'

// One browser File in the active tab, scoped to one project. Neither file
// contents nor handles are persisted by the workbench.
let selected,feedback
export function selectProject(id,file){
  if(file||id!==selected?.id)selected=file?{id,file}:undefined
}
async function readOriginal(file){
  if(!file||file.size>256000||!file.name.toLowerCase().endsWith('.json'))
    throw new Error(t('请选择 64,000 字符以内的 JSON 文件','Select JSON up to 64,000 characters'))
  try{return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}
  catch{throw new Error(t('读取失败，请重选 UTF-8 编码的原文件','Please select the original UTF-8 file again.'))}
}

export function referenceOptions(previous){
  return `<details id="compareOptions" ${previous?'open':''}>
    <summary>${t('可选 · 用本地 JSON 文件核对交付','Optional · Check against a local JSON file')}</summary>
    ${hint(t('预先选一份正确答案。只保存路径和规范化后的 SHA-256，不把答案发给模型。对象字段顺序和空格可不同，值、类型及数组顺序必须一致。','Choose a known-good answer. Only the path and canonical SHA-256 are stored. The reference stays out of prompts. Values, types and array order must match.'))}
    <div class="comparison-input">
      <input type="text" id="checkPath" aria-label="${t('待验收的文件路径','Expected file path')}" placeholder="data/cases.json" maxlength="180" value="${e(previous?.path)}" data-digest="${e(previous?.digest)}">
      <label class="secondary file-label" for="checkFile">${icon('folder',16)}${t('选择对照','Pick JSON')}</label>
      <input id="checkFile" type="file" hidden accept=".json,application/json">
      ${button('clearReference',t('移除','Remove'),{className:'link'})}
    </div>
    <small id="checkSummary">${previous?t('沿用上一份对照摘要','Using previous reference digest')+' · '+e(previous.digest.slice(0,12)):''}</small>
  </details>`
}

export function clearReference(){
  $('#checkPath').value=''
  $('#checkPath').dataset.digest=''
  $('#checkFile').value=''
  $('#checkSummary').textContent=''
}
export function chooseReference(){
  const file=$('#checkFile').files[0]
  if(!file)return
  if(file.size>256000||!file.name.toLowerCase().endsWith('.json')){
    clearReference()
    throw new Error(t('请选择 64,000 字符以内的 JSON 文件','Select JSON up to 64,000 characters'))
  }
  $('#checkPath').value||=file.name
  $('#checkSummary').textContent=t('对照文件','Reference')+' · '+file.name+'  /  '+file.size+' bytes'
}
export async function getReference(){
  const box=$('#checkPath'),path=box.value.trim()
  const file=$('#checkFile').files[0]
  if(!file&&!path&&!box.dataset.digest)return undefined
  if(!path||!file&&!box.dataset.digest)throw new Error(t('请选择对照文件并指定交付路径，或移除对照','Select a reference and path, or remove the check'))
  if(!file)return {path,digest:box.dataset.digest}
  const text=await readOriginal(file)
  try{return {path,digest:await referenceDigest(text)}}
  catch(err){throw new Error(t(err.message,'Select valid JSON up to 64,000 characters. Check duplicate keys, nesting and numeric limits.'))}
}
export function referenceReport(job){
  if(!job.reference)return ''
  const r=job.comparison
  const name=r?.outcome==='pass'?t('对照通过','Match'):r?t('对照失败','Mismatch'):t('待对照','Awaiting comparison')
  return `<div class="comparison-report ${r?.outcome==='fail'?'mismatch':''}">
    <strong>JSON · ${name}</strong>
    <span>${e(r?.reason??job.reference.path)}</span>
    <small>SHA-256 · ${e(job.reference.digest.slice(0,16))}</small>
    ${r?.outcome==='fail'?button('showDiff',t('定位差异','Inspect mismatch'),{symbol:'scan'}):''}</div>`
}

function differenceRows(diff){
  const kinds={length:t('数组长度','Length'),type:t('类型','Type'),value:t('值','Value'),
    missing:t('缺少','Missing'),extra:t('多出','Extra')}
  const types={number:'数字',string:'字符串',boolean:'布尔值',array:'数组',object:'对象',null:'null',absent:'缺失'}
  const shown=diff.count>diff.rows.length?t(' · 仅显示前 12 处',' · First 12 shown'):''
  const title=t('发现 '+diff.count+' 处差异',diff.count+' difference'+(diff.count===1?'':'s'))+shown
  const cell=(label,value,kind)=>`<div><small>${label} · ${t(types[kind],kind)}</small><code>${e(value)}</code></div>`
  return `<div class="diff-heading"><strong>${title}</strong><small>${t('数组下标从 0 开始','Zero-based indices')}</small></div>
    <ol class="diff-list">${diff.rows.map(r=>`<li class="diff-row">
      <div><small>${kinds[r.kind]}</small><code>${e(r.path)}</code></div>
      ${cell(t('期望','Expected'),r.expected,r.beforeType)}
      ${cell(t('实际','Received'),r.actual,r.afterType)}
    </li>`).join('')}</ol>`
}
function currentDiff(job){
  if(feedback?.id!==job.id||feedback.revision!==job.revision||feedback.taskId!==job.comparison?.taskId)
    throw new Error(t('请重新核对当前交付','Check the current delivery again.'))
  return feedback
}
export const reworkNote=job=>currentDiff(job).note
export function confirmedOrder(job){
  const current=currentDiff(job)
  if(!current.previewed||!canReorder(job))throw new Error(t('请先预览新文件','Preview the new file first.'))
  return current.order
}
export function previewReorder(job){
  const current=currentDiff(job)
  if(!current.order||!canReorder(job))return
  const file=job.tasks.find(item=>item.id===current.taskId).output.files[0]
  const content=reorderRows(file.content,current.order)
  const from=current.total,to=current.order.length
  const review=job.routes?.lead.model||job.lead
  modal(t('预览本机整理结果','Preview local changes'),
    `<div class="diff-meta"><code>${e(file.path)}</code><strong>${from} → ${to}</strong></div>`+
    hint(t('从原交付取出 '+to+' 项，移除 '+(from-to)+' 项，保留每项原文。原下标从 0 开始。','Reuse '+to+' delivered items and drop '+(from-to)+'. Each item stays verbatim. Original indices start at zero.'))+
    `<details class="diff-order" ${to<=36?'open':''}><summary>${t('采用的原下标','Original indices used')}</summary><code>${current.order.join(', ')}</code></details>
     <pre id="reorderedContent" class="source-code">${e(content)}</pre>`+
    hint(t('只更新工作台内的交付，上一版可恢复。原测试记录只随旧版保留，请对新文件重新测试。','Only the workbench delivery changes. Restore the previous version to recover its test record. Retest the new file.'))+
    `<div class="notice">${icon('info',16)}<span>${e(t('确认后将整理好的交付发给主控 '+review+' 复核一次，内容会与对照一致。可能消耗额度，副手不重跑，仍由你验收。','Confirm to send the reordered delivery, matching your reference, to '+review+' for one review. Quota may apply. No deputy rerun. You still decide whether to accept.'))}</span></div>`+
    actions(button('showDiff',t('返回差异','Back to differences'))+primary('confirmReorder',t('整理并提交复核','Apply & request review'),'next')),
    {size:'large',cleanup(){feedback=undefined}})
  feedback={...current,previewed:true}
}

export function openDifferences(job){
  const report=job.comparison
  if(report?.outcome!=='fail')return
  const task=job.tasks.find(item=>item.id===report.taskId)
  const file=task?.output?.files.find(output=>output.path===report.path)
  const title=t('定位 JSON 差异','Inspect JSON mismatch')
  const header=`<div class="diff-meta"><code>${e(report.path)}</code><small>SHA-256 · ${e(report.digest.slice(0,16))}</small></div>`
  if(!file||!report.actual){
    const explanation=!file?t('未交付指定文件，请检查任务约定的路径。','File missing. Check the path assigned to the deputy.'):
      t('交付文件无法作为有效 JSON 读取，请先修正格式。','The delivery contains invalid JSON. Fix the format first.')
    modal(title,header+hint(explanation)+hint(report.reason)+actions(button('close',t('关闭','Close'))))
    return
  }
  const canDraft=job.mode!=='demo'&&['ready','changes','interrupted','failed'].includes(job.status)
  let serial=0
  modal(title,header+hint(t('在本页核对原文件。刷新或切换工程后需重选，文件内容不会上传。','Compared in this tab only. Reselect after a reload or project change. The reference stays in your browser.'))+
    `<div class="diff-picker"><span id="diffSource">${t('需要最初选用的 JSON 文件','Original JSON required')}</span>
      <label class="secondary file-label" for="diffFile">${icon('folder',16)}${t('选择原文件','Select original')}
        <input id="diffFile" type="file" accept=".json,application/json"></label></div>
    <div id="diffResult" aria-live="polite"></div>`,{size:'large',cleanup(){serial++;feedback=undefined}})
  const result=$('#diffResult'),picker=$('#diffFile'),source=$('#diffSource')
  async function show(original){
    const token=++serial
    feedback=undefined
    selected=undefined
    result.replaceChildren()
    source.textContent=t('需要最初选用的 JSON 文件','Original JSON required')
    source.classList.remove('verified')
    if(!original)return
    try{
      const text=await readOriginal(original)
      const diff=await compareJSON(text,file.content,report.digest)
      if(token!==serial)return
      if(!diff.count){result.textContent=t('请刷新工程后再试','Refresh the project and try again.');return}
      selectProject(job.id,original)
      source.textContent=t('已核对原文件 · ','Verified file · ')+original.name
      source.classList.add('verified')
      let footer=''
      if(canDraft){
        const reuse=diff.order&&canReorder(job)
        feedback={id:job.id,revision:job.revision,taskId:task.id,note:feedbackFor(diff,language()),order:diff.order,total:diff.total}
        footer=reuse?
          hint(t('所需的 '+diff.order.length+' 项都在交付里。按原下标整理即可，只需主控复核一次。','All '+diff.order.length+' items are present. Reuse them locally and request one lead review.'))+
            actions(button('draftFeedback',t('起草返工要求','Draft feedback'))+primary('previewReorder',t('预览本机整理','Preview local fix'),'next')):
          hint(t('草稿只含数量、数字下标和核对要求，确认提交后才会发给副手。','The editable draft includes counts, numeric indices and checks only. Sending requires confirmation.'))+
            actions(primary('draftFeedback',t('起草返工要求','Draft feedback'),'next'))
      }
      result.innerHTML=differenceRows(diff)+footer
    }catch(err){
      if(token!==serial)return
      const msg=err.code==='wrong-reference'?t(err.message,'This file does not match the saved reference. Choose the original JSON.'):
        t(err.message,'Unable to read the reference. Choose valid UTF-8 JSON up to 64,000 characters.')
      result.innerHTML='<p class="diff-error" role="alert">'+e(msg)+'</p>'
    }
  }
  picker.onchange=()=>void show(picker.files[0])
  if(selected?.id===job.id)void show(selected.file)
}
