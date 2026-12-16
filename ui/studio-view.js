import {icon as baseIcon} from '/icons.js'

export const $ = selector => document.querySelector(selector)
export const dialog = $('#dialog')
export const escape = raw => String(raw??'').replace(/[&<>"']/g,c=>({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c])
let lang = localStorage.getItem('coyde.studio.lang') === 'en' ? 'en' : 'zh'
export const t = (zh,en) => lang==='zh'?zh:en
export const language = () => lang
export function toggleLanguage(){
  lang=lang==='zh'?'en':'zh'
  localStorage.setItem('coyde.studio.lang',lang)
}
export const amount = (n,zh,en) => t(n+' '+zh,n+' '+en+(n===1?'':'s'))

const glyphs = {
  back:'M20 12H4m7-7-7 7 7 7',
  next:'M4 12h16m-7-7 7 7-7 7',
  terminal:'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 4 3 3-3 3m5 0h5',
  command:'M9 9H6a3 3 0 1 1 3-3v12a3 3 0 1 1-3-3h12a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3Z',
  archive:'m3 7 9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5m-9 5v10M7 5l9 5',
  bookmark:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-4-10v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4',
  copy:'M8 7h12v14H8ZM5 17H3V3h12v1',
  branch:'M8 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM20 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM6 7v10M18 7c0 8-12 2-12 10',
  goal:'M21 12a9 9 0 1 1-9-9m5 10a5 5 0 1 1-6-6m1 5 6-6m-2-1v3h3l3-3h-3V2Z',
  progress:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
  blocker:'M12 3 2 20h20ZM12 9v5m0 2.5v.2',
  decision:'m13 2-10 12h8l-1 8 11-13h-9Z',
  reference:'M4 5a8 8 0 0 1 8 1 8 8 0 0 1 8-1v14a8 8 0 0 0-8 1 8 8 0 0 0-8-1ZM12 6v14',
  trash:'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
  scan:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m4-6h10M7 12h10m-10 3h6',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3c-6 5-6 13 0 18 6-5 6-13 0-18Z'
}
export function icon(name,size=16) {
  if(!Object.hasOwn(glyphs,name))return baseIcon(name,size)
  return `<svg width="${size}" height="${size}" fill="none" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[name]}"/></svg>`
}

export function button(action,label,opts={}){
  const {id='',className='secondary',symbol,size=16,quiet=false,disabled=false,title=''}=opts
  const hint=title || (quiet?label:'')
  return `<button type="button" class="${className}" data-do="${action}" data-id="${escape(id)}"
    ${hint?'title="'+escape(hint)+'"':''} ${quiet?'aria-label="'+escape(label)+'"':''} ${disabled?'disabled':''}>${symbol?icon(symbol,size):''}${quiet?'':'<span>'+escape(label)+'</span>'}</button>`
}
export function tool(action,label,symbol,id='',size=16){
  return button(action,label,{symbol,id,size,quiet:true,className:'tool'})
}
export const primary=(action,label,symbol,id='')=>button(action,label,{symbol,id,className:'primary'})
export const textButton=(action,label,symbol,id='')=>button(action,label,{symbol,id,size:14,className:'text-btn'})
export const actions=html=>'<div class="actions">'+html+'</div>'
export const cancel=()=>button('close',t('取消','Cancel'))
export const field=(id,label,content)=>`<label class="field" for="${id}">${escape(label)}</label>${content}`
export const hint=txt=>'<p class="hint">'+escape(txt)+'</p>'

let timer, closeHook
export function toast(message){
  const notice=$('#notification')
  clearTimeout(timer)
  notice.textContent=message
  notice.hidden=false
  timer=setTimeout(()=>notice.hidden=true,3800)
}
export function fail(err){
  const msg=err.message || t('操作失败，请重试','Something went wrong. Try again.')
  if(dialog.open && $('#error')){
    $('#error').textContent=msg
    $('#error').scrollIntoView({block:'nearest'})
  }else toast(msg)
}

export function modal(title,content,{size='',cleanup}={}){
  closeHook?.()
  closeHook=cleanup
  dialog.className=size
  dialog.innerHTML=`<header class="dialog-header"><h2 id="dialogTitle">${escape(title)}</h2>${tool('close',t('关闭','Close'),'close', '',19)}</header>
    <div class="dialog-body">${content}</div><div id="error" role="alert"></div>`
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
export function close(force=false){
  if(!dialog.open)return true
  if(!force && Array.from(dialog.querySelectorAll('[data-track]')).some(node=>node.value!==node.defaultValue)
    && !confirm(t('放弃尚未保存的修改？','Discard unsaved changes?')))return false
  closeHook?.()
  closeHook=undefined
  dialog.close()
  dialog.replaceChildren()
  return true
}
dialog.addEventListener('cancel',event=>{event.preventDefault();close()})

export async function api(action,fields={},signal){
  const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...fields,action}), signal})
  const result=await response.json()
  if(!response.ok)throw new Error(result.error || t('操作失败','Request failed'))
  return result
}
