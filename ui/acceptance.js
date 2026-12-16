import {$,t,hint,escape as e,button,icon} from './studio-view.js'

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
  return {path,content:new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}
}
export function referenceReport(job){
  if(!job.reference)return ''
  const r=job.comparison
  const name=r?.outcome==='pass'?t('对照通过','Match'):r?t('对照失败','Mismatch'):t('待对照','Awaiting comparison')
  return `<div class="comparison-report ${r?.outcome==='fail'?'mismatch':''}">
    <strong>JSON · ${name}</strong>
    <span>${e(r?.reason??job.reference.path)}</span>
    <small>SHA-256 · ${e(job.reference.digest.slice(0,16))}</small></div>`
}
