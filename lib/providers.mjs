import {DispatchError,dispatchSchema} from './dispatch-plan.mjs'

const preset=(label,baseUrl,lead,deputy,docs)=>Object.freeze({label,baseUrl,lead,deputy,docs})
export const presets=Object.freeze({
  openai:preset('OpenAI','https://api.openai.com/v1','gpt-6.3-astra','gpt-6-luna',
    'https://developers.openai.com/api/docs/models'),
  deepseek:preset('DeepSeek','https://api.deepseek.com','deepseek-v4-pro','deepseek-flash',
    'https://api-docs.deepseek.com/quick_start/pricing'),
  glm:preset('智谱 GLM','https://open.bigmodel.cn/api/paas/v4','glm-5.4','glm-5.3-flash',
    'https://docs.bigmodel.cn/cn/guide/start/quick-start'),
  zai:preset('Z.AI','https://api.z.ai/api/paas/v4','glm-5.4','glm-5.3-flash',
    'https://docs.z.ai/guides/overview/quick-start')
})

const maxBytes=2*1024*1024
const maxText=150_000
const phases=['plan','work','review']
// Only these locally authored errors may cross the transport boundary.
class ProviderError extends DispatchError {}
const invalid=()=>new ProviderError('模型未返回符合本阶段要求的完整 JSON，请检查模型和任务后重试')
const oversized=()=>new ProviderError('模型响应超过大小上限，请缩小任务后重试')

// The application supplies custom baseUrl from trusted local configuration.
// Never accept a destination, headers or tools from the project or model.
function endpoint(provider,baseUrl){
  if(typeof provider!=='string')throw new ProviderError('请选择支持的模型服务')
  if(Object.hasOwn(presets,provider))return presets[provider].baseUrl+(provider==='openai'?'/responses':'/chat/completions')
  if(provider!=='custom')throw new ProviderError('请选择支持的模型服务')
  const fail=()=>new ProviderError('自定义模型地址须为 HTTPS 或本机 http://127.0.0.1，不能带登录信息、参数或片段')
  if(typeof baseUrl!=='string'||baseUrl.length>2048||!/^https?:\/\/[^/]/i.test(baseUrl)||
    /[\\\s?#@\p{Cc}\p{Cf}]/u.test(baseUrl)||!URL.canParse(baseUrl))throw fail()
  const url=new URL(baseUrl)
  if(url.username||url.password||!url.hostname||
    (url.protocol!=='https:'&&!/^http:\/\/127\.0\.0\.1(?::\d+)?(?:\/|$)/i.test(baseUrl)))throw fail()
  return url.href.replace(/\/+$/,'')+'/chat/completions'
}

function prepare({provider,baseUrl,model,apiKey='',phase,prompt,timeoutMs=240_000,signal}){
  if(!phases.includes(phase))throw new ProviderError('请指定规划、执行或复核阶段')
  const url=endpoint(provider,baseUrl)
  const name=model??(provider==='custom'?undefined:presets[provider][phase==='work'?'deputy':'lead'])
  if(typeof name!=='string'||!/^[\x21-\x7e]{1,256}$/.test(name))throw new ProviderError('请指定有效的模型名称')
  if(typeof apiKey!=='string'||!/^[\x21-\x7e]{0,4096}$/.test(apiKey)||(!apiKey&&!url.startsWith('http://127.0.0.1'))) {
    throw new ProviderError('请检查模型服务的 API Key')
  }
  if(typeof prompt!=='string'||!prompt.trim()||!prompt.isWellFormed()||prompt.length>maxBytes){
    throw new ProviderError('模型请求为空、格式有误或超过大小上限')
  }
  if(apiKey&&(prompt.includes(apiKey)||name.includes(apiKey)||(provider==='custom'&&url.includes(apiKey)))){
    throw new ProviderError('请求内容包含服务凭据，请移除后再试')
  }
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>2_147_483_647||
    (signal!==undefined&&!(signal instanceof AbortSignal)))throw new ProviderError('模型超时或取消参数无效')
  const schema=dispatchSchema(phase,['deputy'])
  const maxTokens=phase==='work'?32_768:16_384
  const responses=provider==='openai'
  const payload=responses?{
    model:name,input:prompt,store:false,stream:false,max_output_tokens:maxTokens,
    text:{format:{type:'json_schema',name:'coyde_'+phase,strict:true,schema}}
  }:{
    model:name,stream:false,max_tokens:maxTokens,
    messages:[
      {role:'system',content:'只输出符合任务格式的单个 JSON 对象。不要调用工具，不要添加字段，不要包含密钥或凭据。'},
      {role:'user',content:prompt}
    ],
    // Some self-hosted Chat Completions servers do not implement JSON mode.
    ...(provider==='custom'?{}:{response_format:{type:'json_object'}})
  }
  const body=JSON.stringify(payload)
  if(Buffer.byteLength(body)>maxBytes)throw new ProviderError('模型请求超过 2 MiB，请缩小任务后重试')
  const headers={'Content-Type':'application/json',Accept:'application/json'}
  if(apiKey)headers.Authorization='Bearer '+apiKey
  return {url,headers,body,apiKey,schema,responses,signal,timeoutMs}
}

function statusFailure(status){
  const hint=({
    400:'请检查模型、输出格式及上下文长度',401:'请检查 API Key',402:'请检查账户余额',
    403:'请检查模型访问权限',404:'请检查模型名称与服务地址',429:'请检查额度或稍后再试'
  })[status]??'请稍后重试'
  const code=Number.isInteger(status)&&status>=100&&status<=599?'（HTTP '+status+'）':''
  return new ProviderError('模型请求失败'+code+'，'+hint)
}

async function readBody(response,signal){
  if(!response.ok||response.redirected||signal.aborted){
    response.body?.cancel().catch(()=>{})
    if(response.redirected)throw new ProviderError('模型服务不允许重定向')
    throw statusFailure(response.status)
  }
  if(!response.body)throw invalid()
  const reader=response.body.getReader()
  const cancel=()=>reader.cancel().catch(()=>{})
  signal.addEventListener('abort',cancel,{once:true})
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,raw=''
  try{
    // Count decoded bytes, including chunked or transparently decompressed replies.
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>maxBytes)throw oversized()
      raw+=decoder.decode(value,{stream:true})
    }
    raw+=decoder.decode()
    return JSON.parse(raw)
  }catch(error){
    cancel()
    if(error instanceof ProviderError)throw error
    throw invalid()
  }finally{
    signal.removeEventListener('abort',cancel)
    reader.releaseLock()
  }
}

function responseText(data){
  if(data.status!=='completed'||data.incomplete_details||!Array.isArray(data.output))throw invalid()
  const messages=data.output.filter(item=>item?.type!=='reasoning')
  const message=messages[0]
  if(messages.length!==1||message?.type!=='message'||message.role!=='assistant'||
    (message.status&&message.status!=='completed')||!Array.isArray(message.content)||
    message.content.length!==1||message.content[0]?.type!=='output_text')throw invalid()
  return message.content[0].text
}

function chatText(data){
  const choice=data.choices?.[0],message=choice?.message
  const hasCalls=value=>value!=null&&(!Array.isArray(value)||value.length>0)
  if(!Array.isArray(data.choices)||data.choices.length!==1||choice?.finish_reason!=='stop'||
    message?.role!=='assistant'||message.refusal||message.function_call||
    hasCalls(message.tool_calls)||hasCalls(message.server_tool_calls))throw invalid()
  return message.content
}

// Validate just the schema vocabulary owned by dispatch-plan. Path safety,
// dependency graphs and review policy remain the responsibility of the bridge.
function conforms(value,schema,key){
  if(schema.anyOf)return schema.anyOf.some(option=>conforms(value,option,key))
  switch(schema.type){
    case 'null':return value===null
    case 'string':return typeof value==='string'&&value.isWellFormed()&&
      (!schema.enum||schema.enum.includes(value))&&(!key||!value.includes(key))
    case 'array':return Array.isArray(value)&&value.every(item=>conforms(item,schema.items,key))
    case 'object':return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
      schema.required.every(name=>Object.hasOwn(value,name))&&
      Object.keys(value).every(name=>Object.hasOwn(schema.properties,name)&&conforms(value[name],schema.properties[name],key))
    default:return false
  }
}

const counter=value=>Number.isSafeInteger(value)&&value>=0?value:null
function extract(data,{responses,schema,apiKey}){
  if(!data||data.error)throw invalid()
  const text=responses?responseText(data):chatText(data)
  if(typeof text!=='string'||!text.trim())throw invalid()
  if(text.length>maxText)throw oversized()
  let output
  try{output=JSON.parse(text)}catch{throw invalid()}
  if(!conforms(output,schema,apiKey))throw invalid()
  const usage=data.usage??{}
  return {text:JSON.stringify(output),usage:{
    input:counter(responses?usage.input_tokens:usage.prompt_tokens),
    output:counter(responses?usage.output_tokens:usage.completion_tokens),
    cached:counter(responses?usage.input_tokens_details?.cached_tokens:
      usage.prompt_tokens_details?.cached_tokens??usage.prompt_cache_hit_tokens)
  }}
}

export async function callProvider(input={},options={}){
  const request=prepare(input??{})
  const {signal,timeoutMs,url,headers,body}=request
  if(signal?.aborted)throw new ProviderError('模型请求已取消')
  const timer=new AbortController()
  const joined=signal?AbortSignal.any([signal,timer.signal]):timer.signal
  const id=setTimeout(()=>timer.abort(),timeoutMs)
  const fetchImpl=options?.fetchImpl??globalThis.fetch
  let onAbort
  try{
    // Race the entire operation, including body reads and injected transports
    // that do not implement cooperative cancellation.
    const cancelled=new Promise((_,reject)=>{
      onAbort=()=>reject(new ProviderError(signal?.aborted?'模型请求已取消':'模型请求超时'))
      joined.addEventListener('abort',onAbort,{once:true})
    })
    const send=async()=>{
      const response=await fetchImpl(url,{method:'POST',headers,body,signal:joined,redirect:'error',credentials:'omit'})
      const data=await readBody(response,joined)
      return extract(data,request)
    }
    return await Promise.race([send(),cancelled])
  }catch(error){
    if(error instanceof ProviderError)throw error
    // Never forward error messages, causes, raw bodies or abort reasons.
    throw new ProviderError('模型服务连接失败，请检查网络与服务地址')
  }finally{
    clearTimeout(id)
    joined.removeEventListener('abort',onAbort)
  }
}
