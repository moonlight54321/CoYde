import {redact} from '/handoff.mjs'
import {$,t,amount,escape as e,modal,button,actions,cancel,api,fail,hint,close,icon} from './studio-view.js'

const pageSize=24
const encoder=new TextEncoder()
const limit=2*1024*1024
let review

export function openFile(file,loaded,query=''){
  if(!file)return
  if(!/\.(jsonl|json|txt|md)$/i.test(file.name))throw new Error(t('仅支持 JSONL、JSON、TXT 和 MD','Supported files: JSONL, JSON, TXT, MD'))
  const worker=new Worker('/studio-worker.js',{type:'module'})
  modal(t('本地读取会话','Reading locally'),
    `<p>${e(file.name)}</p><progress id="progress" max="100" value="0"></progress>`+
    hint(t('解析在当前浏览器内进行，你可以随时取消','The browser reads the file locally. You can cancel at any time.'))+
    actions(cancel()),{cleanup:()=>worker.terminate()})
  worker.onmessage=({data})=>{
    if(data.percent!==undefined){$('#progress').value=data.percent;return}
    if(data.error){worker.terminate();fail(new Error(data.error));return}
    render(file,loaded,data.result,query)
  }
  worker.onerror=event=>{
    event.preventDefault()
    worker.terminate()
    fail(new Error(t('读取失败，请检查文件格式及浏览器设置','Could not read this file. Check its format and browser settings.')))
  }
  worker.postMessage({file,query})
}

function render(file,loaded,data,query){
  const skipped=data.invalid+data.oversized
  const info=[amount(data.visible,'条可见消息','visible message')]
  if(data.lines)info.unshift(amount(data.lines,'行','line'))
  if(skipped)info.push(t('跳过异常或超限记录 '+skipped+' 条',skipped+' oversized or invalid'))
  const more=data.omitted?hint(t('仅保留最近匹配的 '+data.messages.length+' 条，较早的 '+data.omitted+' 条已省略。请用关键词重扫原文件','Only the latest '+data.messages.length+' matches are displayed. Search the full file to recover '+data.omitted+' older matches.')):''
  const canScan=data.omitted>0||query.length>0
  const state={file,loaded,data,chosen:new Set(),page:0,matched:[],masked:true}
  modal(t('选择要导入的消息','Select messages to import'),
    `<div class="scan-info">${icon('file',17)}<span>${e(file.name)}</span><small>${info.join(' · ')}</small></div>
      ${more}
      <div class="log-filter">
        <div class="search-field">${icon('search')}<input type="search" id="logQuery" autocomplete="off" placeholder="${t('筛选消息内容','Filter messages')}" value="${e(query)}" aria-label="${t('筛选消息内容','Filter messages')}"></div>
        ${canScan?button('rescan',t('重扫原文件','Rescan file')):''}
        ${button('selectMatches',t('只选匹配项','Select matches'))}
        ${button('clearSelection',t('清空','Clear'),{className:'text-btn'})}
      </div>
      <div class="records"></div>
      <div class="paging">
        <span id="matchCount"></span>
        ${button('prev',t('上一页','Previous'),{className:'text-btn'})}
        <span id="pageNumber"></span>
        ${button('next',t('下一页','Next'),{className:'text-btn'})}
      </div>
      <label class="checkline"><input type="checkbox" id="mask" checked>${t('遮蔽常见密钥、邮箱和用户目录','Mask common secrets, email addresses and home paths')}</label>
      ${hint(t('仅选中的内容会写入本机。请检查自动遮蔽可能遗漏的信息','Only selected messages will be saved locally. Check for sensitive details the filter may miss.'))}
      <div class="actions"><span class="selection-info" id="selectedCount"></span>${cancel()}${button('importSelected',t('导入所选','Import selected'),{className:'primary'})}</div>`,
    {size:'wide',cleanup:()=>{review=undefined}})
  review=state
  $('#logQuery').oninput=filter
  $('#mask').onchange=()=>{review.masked=$('#mask').checked;draw()}
  $('.records').onchange=event=>{
    if(!event.target.matches('[data-row]'))return
    const i=Number(event.target.dataset.row)
    if(event.target.checked)review.chosen.add(i)
    else review.chosen.delete(i)
    tally()
  }
  filter()
  $('#logQuery').focus()
}

function filter(){
  const term=$('#logQuery').value.trim().toLowerCase()
  review.matched=[]
  review.page=0
  review.data.messages.forEach((m,i)=>{if(!term||m.content.toLowerCase().includes(term))review.matched.push(i)})
  draw()
}

function draw(){
  const {data,matched,page,chosen,masked}=review
  const total=Math.max(1,Math.ceil(matched.length/pageSize))
  const root=$('.records')
  root.innerHTML=matched.slice(page*pageSize,(page+1)*pageSize).map(i=>{
    const {role,content,line}=data.messages[i]
    return `<label class="log-row">
      <input data-row="${i}" type="checkbox" ${chosen.has(i)?'checked':''}>
      <span><small>${line?'L'+line:'#'+(i+1)} · ${role==='user'?t('开发者','Developer'):'Agent'}</small>
        <span class="log-text">${e(masked?redact(content).value:content)}</span></span></label>`
  }).join('')||hint(t('没有匹配的可见消息','No visible messages match'))
  root.scrollTop=0
  $('#matchCount').textContent=t(matched.length+' 条匹配',matched.length+' '+(matched.length===1?'match':'matches'))
  $('#pageNumber').textContent=(page+1)+' / '+total
  $('[data-do="prev"]').disabled=page===0
  $('[data-do="next"]').disabled=page+1>=total
  $('[data-do="selectMatches"]').disabled=!matched.length
  tally()
}

function tally(){
  const count=review.chosen.size
  $('#selectedCount').textContent=t('已选 '+count+' / 500',count+' of 500 selected')
  $('[data-do="importSelected"]').disabled=!count||count>500
  $('#error').textContent=count>500?t('每次最多选择 500 条，请缩小筛选范围','Narrow your filter to at most 500 messages'):''
}

export async function fileAction(action){
  if(!review)return
  const {file,loaded,matched,data,chosen,masked}=review
  switch(action){
    case 'selectMatches':review.chosen=new Set(matched);draw();break
    case 'clearSelection':chosen.clear();draw();break
    case 'prev':review.page--;draw();break
    case 'next':review.page++;draw();break
    case 'rescan':openFile(file,loaded,$('#logQuery').value.trim());break
    case 'importSelected': {
      if(!chosen.size||chosen.size>500)return
      const messages=data.messages.filter((_,i)=>chosen.has(i)).map(({role,content,line})=>({
        role,content:masked?redact(content).value:content,line
      }))
      const title=t('导入会话','Imported chat')+' · '+new Date().toLocaleString()
      const input=JSON.stringify({title,messages})
      if(encoder.encode(input).length>limit)throw new Error(t('所选内容超过 2 MiB，请减少选择','Selected messages exceed 2 MiB. Select fewer rows.'))
      const session=await api('import',{format:'json',input})
      close(true)
      await loaded(session)
      break
    }
  }
}
