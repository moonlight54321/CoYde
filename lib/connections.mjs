import {createHash} from 'node:crypto'
import {DispatchError} from './dispatch-plan.mjs'
import {callProvider,presets} from './providers.mjs'

function customOptions(raw) {
  if(!raw)return null
  if(typeof raw!=='string'||raw.length>2048||!/^https?:\/\/[^/]/i.test(raw)||
    /[\\\s?#@\p{Cc}\p{Cf}]/u.test(raw)||!URL.canParse(raw))throw new DispatchError('自定义服务地址无效')
  const url=new URL(raw)
  const optionalKey=/^http:\/\/127\.0\.0\.1(?::\d+)?(?:\/|$)/i.test(raw)
  if(url.username||url.password||!url.hostname||(!optionalKey&&url.protocol!=='https:')){
    throw new DispatchError('自定义服务地址仅支持 HTTPS 或本机 http://127.0.0.1')
  }
  return {label:'自定义兼容服务',baseUrl:url.origin,lead:'',deputy:'',optionalKey}
}

const routeDigest=base=>createHash('sha256').update(base).digest('hex')
function rejectKeys(value,keys){
  // Walk decoded strings so JSON escaping cannot smuggle a token into storage.
  if(!keys.length)return
  const pending=[value]
  while(pending.length){
    const item=pending.pop()
    if(typeof item==='string'){
      if(keys.some(k=>item.includes(k)))throw new DispatchError('内容中包含当前服务凭据，请移除后再试')
    }else if(item&&typeof item==='object'){
      for(const name of Object.keys(item))pending.push(name,item[name])
    }
  }
}

// The only owner of API keys is this closure. Public snapshots are projections,
// never a spread or serialization of credential-bearing objects.
export function createConnections({customBaseUrl,providerCall=callProvider}={}){
  const catalog={...presets}
  const custom=customOptions(customBaseUrl)
  if(custom)catalog.custom=custom
  let live=null
  const keys=()=>live?[live.lead.apiKey,live.deputy.apiKey].filter(Boolean):[]
  const publicRoute=({provider,model})=>({
    provider,label:catalog[provider].label,model,
    ...(provider==='custom'?{endpointId:routeDigest(customBaseUrl)}:{})
  })
  const routes=()=>live?{lead:publicRoute(live.lead),deputy:publicRoute(live.deputy)}:null
  const status=()=>({enabled:true,presets:structuredClone(catalog),routes:routes()})
  function read(input,role,lead){
    const provider=input?.provider??lead?.provider
    if(typeof provider!=='string'||!Object.hasOwn(catalog,provider))throw new DispatchError('请选择可用的模型服务')
    const preset=catalog[provider]
    const model=input?.model||preset[role]
    if(typeof model!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_.+/-]{0,191}$/.test(model)){
      throw new DispatchError('请检查模型名称，只填写模型 ID')
    }
    const apiKey=input?.apiKey??(lead?.provider===provider?lead.apiKey:'')
    if(typeof apiKey!=='string'||!(preset.optionalKey&&apiKey==='')&&!/^[\x21-\x7e]{6,4096}$/.test(apiKey)){
      throw new DispatchError('请检查'+preset.label+' 的 API Key，跨服务需分别填写')
    }
    return {provider,model,apiKey,...(provider==='custom'?{baseUrl:customBaseUrl}:{})}
  }
  function save(input){
    const lead=read(input.lead,'lead')
    const deputy=read(input.deputy,'deputy',lead)
    rejectKeys([lead.model,deputy.model,customBaseUrl],[...keys(),lead.apiKey,deputy.apiKey].filter(Boolean))
    live={lead,deputy}
    return status()
  }
  function match(expected){
    const current=routes()
    if(!current)throw new DispatchError('请先在连接设置填写 API Key')
    if(expected&&JSON.stringify(current)!==JSON.stringify(expected))throw new DispatchError('当前服务或模型与工程分工不一致，请恢复原设置或新建工程')
    return current
  }
  const guard=value=>rejectKeys(value,keys())
  async function run({phase,prompt,signal},expected){
    match(expected)
    guard(prompt)
    const route=phase==='work'?live.deputy:live.lead
    try{
      const response=await providerCall({...route,phase,prompt,signal})
      guard(response.text)
      return response
    }catch(error){
      if(error instanceof DispatchError){guard(error.message);throw error}
      throw new DispatchError('模型请求失败，请检查服务配置')
    }
  }
  return {guard,status,save,match,run,clear(){live=null;return status()}}
}
