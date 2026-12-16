import {$,dialog,t,escape as e,api,actions,button,primary,cancel,icon,hint,modal} from './studio-view.js'

const password=(id,label)=>`<label class="field" for="${id}">${label}</label>
  <input type="password" id="${id}" placeholder="${t('只留在本次服务进程中','Held in this server process only')}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="4096">`
const providerList=(direct,id)=>Object.entries(direct.presets).map(([k,v])=>`<option value="${e(k)}" ${k===id?'selected':''}>${e(v.label)}</option>`).join('')
export function routeTitle(route){
  return e(route.label)+' · '+e(route.model)
}
export function routePair(routes){
  if(!routes)return ''
  return `<div class="key-pair">
    <div><i>1</i><span>${t('主控 · 定方案和复核','Lead · Plan & review')}</span><strong>${routeTitle(routes.lead)}</strong></div>
    <div><i>2</i><span>${t('副手 · 逐项交付','Deputy · Deliver')}</span><strong>${routeTitle(routes.deputy)}</strong></div>
  </div>`
}
export function connectionCard({direct}){
  if(!direct.enabled)return hint(t('当前只启用了本地演练或模拟端。启动 CoYde.cmd 可使用 API Key。','Launch CoYde.cmd for API key setup.'))
  return `<div class="direct-card">
    <h3>${icon('decision',18)}${t('API 直连','Direct API')}<small>${direct.routes?t('已配置 · 未验证','Configured · Not probed'):t('免装 CLI','No CLI required')}</small></h3>
    ${direct.routes?routePair(direct.routes):hint(t('同一家服务一把 Key 就能配好主控和副手。也可分别选服务。','Use one key for both models or choose separate services.'))}
    <div class="key-actions">${primary('keys',direct.routes?t('更换服务或 Key','Replace settings'):t('填 API Key 开工','Set up an API key'),'link')}
      ${direct.routes?button('clearKeys',t('清除 Key','Clear keys'),{symbol:'trash'}):''}</div>
  </div>`
}
export function credentialFields(direct){
  const current=direct.routes
  const mixed=current&&current.lead.provider!==current.deputy.provider
  return `<div id="keyEditor">
    <div class="field split-label"><label for="keyProvider">${t('模型服务','Provider')}</label>
      <a id="keyDocs" class="link" rel="noreferrer noopener" target="_blank">${t('服务商文档','Provider docs')} ${icon('next',13)}</a></div>
    <select id="keyProvider">${providerList(direct,current?.lead.provider)}</select>
    <div class="endpoint-hint" id="keyTarget"></div>
    ${password('keySecret','API Key')}
    <div id="modelPreview"></div>
    <label class="check split-check"><input type="checkbox" id="separateProvider" ${mixed?'checked':''}>${t('副手使用另一家服务','Use a different provider for the deputy')}</label>
    <div id="peerZone" hidden>
      <label class="field" for="peerProvider">${t('副手服务','Deputy provider')}</label>
      <select id="peerProvider">${providerList(direct,current?.deputy.provider||'deepseek')}</select>
      <div id="peerTarget" class="endpoint-hint"></div>
      ${password('peerSecret',t('副手 API Key','Deputy API key'))}
    </div>
    <details id="modelFields">
      <summary>${t('自选模型 ID','Override model IDs')}</summary>
      <div class="model-inputs">
        <label>${t('主控','Lead')}<input id="leadModel" type="text" maxlength="192" autocomplete="off" spellcheck="false"></label>
        <label>${t('副手','Deputy')}<input id="peerModel" type="text" maxlength="192" autocomplete="off" spellcheck="false"></label>
      </div>
    </details>
    <div class="notice">${icon('shield',16)}<span>${t('保存设置不调用模型。Key 保留到本机服务退出或手动清除，关网页不会清除。模型权限、价格和用量由服务商决定。','Saving makes no model calls. Keys live until you clear them or the server exits, even if the tab closes. Provider access and fees apply.')}</span></div>
  </div>`
}
export function wipeFields(){
  for(const id of ['keySecret','peerSecret']){
    const box=$('#'+id)
    if(box)box.value=''
  }
}

export function bindCredentials(direct) {
  const presets=direct.presets
  const pair=$('#separateProvider')
  const lead=$('#keyProvider'),peer=$('#peerProvider')
  const a=$('#leadModel'),b=$('#peerModel')
  const target=(role,service)=>{
    $('#'+role+'Target').textContent=service.baseUrl+(service.optionalKey?t(' · 本机可不填 Key',' · Key optional on loopback'):'')
    const box=$('#'+role+'Secret')
    box.placeholder=service.optionalKey?t('选填','Optional'):t('粘贴服务商提供的 Key','Paste your provider key')
    box.required=!service.optionalKey
  }
  function preview(){
    const first=presets[lead.value],second=presets[pair.checked?peer.value:lead.value]
    const route=(service,field)=>({label:service.label,model:field.value.trim()||t('请指定模型','Set model ID')})
    $('#modelPreview').innerHTML=routePair({lead:route(first,a),deputy:route(second,b)})
  }
  function sync(kind){
    const first=presets[lead.value]
    if(peer.value===lead.value)peer.value=Object.keys(presets).find(k=>k!==lead.value)
    for(const opt of peer.options)opt.disabled=opt.value===lead.value
    const second=pair.checked?presets[peer.value]:first
    $('#peerZone').hidden=!pair.checked
    const docs=$('#keyDocs')
    docs.hidden=!first.docs
    if(first.docs)docs.href=first.docs
    else docs.removeAttribute('href')
    target('key',first)
    target('peer',second)
    if(kind==='init'||kind==='lead')a.value=kind==='init'&&direct.routes?direct.routes.lead.model:first.lead
    b.value=kind==='init'&&direct.routes?direct.routes.deputy.model:second.deputy
    if(!a.value||!b.value)$('#modelFields').open=true
    if(kind==='lead')$('#keySecret').value=''
    $('#peerSecret').value=''
    preview()
  }
  lead.onchange=()=>sync('lead')
  pair.onchange=peer.onchange=()=>sync('deputy')
  a.oninput=b.oninput=preview
  sync('init')
}

export function keySetup(state){
  modal(t('接入主控与副手','Connect your pair'),credentialFields(state.direct)+
    actions(cancel()+primary('saveKeys',t('保存并新建工程','Save & start a project'),'next')),{cleanup:wipeFields})
  bindCredentials(state.direct)
  $('#keySecret').focus()
}
export async function saveCredentials(state){
  const mixed=$('#separateProvider').checked
  const lead={provider:$('#keyProvider').value,model:$('#leadModel').value.trim(),apiKey:$('#keySecret').value.trim()}
  const deputy={provider:mixed?$('#peerProvider').value:lead.provider,model:$('#peerModel').value.trim()}
  if(mixed)deputy.apiKey=$('#peerSecret').value.trim()
  if(!lead.model||!deputy.model){
    $('#modelFields').open=true
    throw new Error(t('请完整填写两个模型 ID','Enter both model IDs'))
  }
  if(!lead.apiKey&&!state.direct.presets[lead.provider].optionalKey||
    mixed&&!deputy.apiKey&&!state.direct.presets[deputy.provider].optionalKey){
    throw new Error(t('请填写所选服务的 API Key','Enter a key for each selected provider'))
  }
  state.direct=await api('providers',{op:'save',lead,deputy})
  wipeFields()
  return state.direct
}

export function meterDetails(job){
  if(job.mode==='demo'||!job.meter)return ''
  const row=(role,label)=>{
    const x=job.meter[role]
    const usage=x.reported?`<span>${t('输入','Input')} ${x.input} · ${t('输出','Output')} ${x.output} tokens</span>`:''
    return `<div><strong>${label}</strong><span>${x.calls} ${t('次请求','requests')} · ${x.chars.toLocaleString()} ${t('字符','chars')}</span>${usage}
      ${job.mode==='api'&&x.calls>0?`<small>${t('用量回执','Usage reports')} ${x.reported} / ${x.calls}</small>`:''}</div>`
  }
  return `<div class="meter">${row('lead',t('主控','Lead'))}${row('deputy',job.strategy==='pair'?t('副手','Deputy'):t('执行','Workers'))}</div>`
}
